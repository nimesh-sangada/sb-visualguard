import pixelmatch from "pixelmatch";
import { PNG } from "pngjs";
import { clusterRegions } from "./regions";
import type { CompareOptions, CompareOutcome, CompareResult, Rect } from "./types";

export const ALGORITHM_VERSION = "sbvg-diff/1.0.0+pixelmatch-7.2.0";

export const DEFAULT_COMPARE_OPTIONS = {
  threshold: 0.1,
  includeAA: false,
  regionTileSize: 8,
  regionMergeGap: 16,
  maxRegions: 50,
} as const;

const DENOMINATOR_DEFINITION =
  "comparablePixels = canvasWidth x max(baselineHeight, currentHeight) - maskedPixels. " +
  "Images are padded to a common canvas without rescaling; pixels that exist in only one image (added/removed band) count as changed unless masked.";

export function decodePng(buf: Buffer): PNG {
  return PNG.sync.read(buf);
}

/** Build a bitmap (1 = masked) for the union of rects, clamped to the canvas. Returns masked count. */
export function buildMask(width: number, height: number, rects: Rect[]): { mask: Uint8Array; count: number } {
  const mask = new Uint8Array(width * height);
  for (const r of rects) {
    const x0 = Math.max(0, Math.floor(r.x));
    const y0 = Math.max(0, Math.floor(r.y));
    const x1 = Math.min(width, Math.ceil(r.x + r.width));
    const y1 = Math.min(height, Math.ceil(r.y + r.height));
    if (x1 <= x0 || y1 <= y0) continue;
    for (let y = y0; y < y1; y++) mask.fill(1, y * width + x0, y * width + x1);
  }
  let count = 0;
  for (let i = 0; i < mask.length; i++) count += mask[i]!;
  return { mask, count };
}

/**
 * Compare two PNG screenshots. Widths must match (same viewport/profile); heights may differ
 * (full-page). Never rescales. Returns INCOMPATIBLE instead of stretching images.
 */
export function compareImages(baselineBuf: Buffer, currentBuf: Buffer, opts: CompareOptions = {}): CompareOutcome {
  const threshold = opts.threshold ?? DEFAULT_COMPARE_OPTIONS.threshold;
  const includeAA = opts.includeAA ?? DEFAULT_COMPARE_OPTIONS.includeAA;
  const regionTileSize = opts.regionTileSize ?? DEFAULT_COMPARE_OPTIONS.regionTileSize;
  const regionMergeGap = opts.regionMergeGap ?? DEFAULT_COMPARE_OPTIONS.regionMergeGap;
  const maxRegions = opts.maxRegions ?? DEFAULT_COMPARE_OPTIONS.maxRegions;
  const masks = opts.masks ?? [];

  if (!(threshold >= 0 && threshold <= 1)) throw new RangeError("threshold must be within 0..1");

  const a = decodePng(baselineBuf);
  const b = decodePng(currentBuf);
  const baseline = { width: a.width, height: a.height };
  const current = { width: b.width, height: b.height };

  if (a.width !== b.width) {
    return {
      kind: "INCOMPATIBLE",
      reason: `Width differs (${a.width}px vs ${b.width}px). Screenshots from different viewports are not compared; recapture with a matching profile.`,
      baseline,
      current,
    };
  }

  const W = a.width;
  const H = Math.max(a.height, b.height);
  const hMin = Math.min(a.height, b.height);
  const total = W * H;

  const { mask, count: maskedPixels } = buildMask(W, H, masks);
  const comparablePixels = total - maskedPixels;

  // Overlap buffers (W x hMin). Copy so originals are untouched.
  const overlapLen = W * hMin * 4;
  const ov1 = Buffer.from(a.data.subarray(0, overlapLen));
  const ov2 = Buffer.from(b.data.subarray(0, overlapLen));
  // Neutralise masked pixels in the overlap so they can never register as change.
  for (let p = 0; p < W * hMin; p++) {
    if (mask[p]) {
      const o = p * 4;
      ov2[o] = ov1[o]!;
      ov2[o + 1] = ov1[o + 1]!;
      ov2[o + 2] = ov1[o + 2]!;
      ov2[o + 3] = ov1[o + 3]!;
    }
  }

  const pmOut = Buffer.alloc(overlapLen);
  const overlapChangedPixels =
    hMin > 0
      ? pixelmatch(ov1, ov2, pmOut, W, hMin, {
          threshold,
          includeAA,
          diffMask: true,
          diffColor: [255, 0, 0],
          aaColor: [255, 255, 0],
          alpha: 0,
        })
      : 0;

  // Changed bitmap over the full canvas.
  const changed = new Uint8Array(total);
  let verifyCount = 0;
  for (let p = 0; p < W * hMin; p++) {
    const o = p * 4;
    if (pmOut[o + 3]! > 0 && pmOut[o] === 255 && pmOut[o + 1] === 0 && pmOut[o + 2] === 0) {
      changed[p] = 1;
      verifyCount++;
    }
  }
  if (verifyCount !== overlapChangedPixels) {
    // Defensive: pixelmatch count is authoritative for the metric; bitmap is for regions only.
    // A mismatch indicates an output-colour collision and must be visible in tests.
    throw new Error(`Internal diff bitmap mismatch: bitmap=${verifyCount} pixelmatch=${overlapChangedPixels}`);
  }

  let bandChangedPixels = 0;
  for (let p = W * hMin; p < total; p++) {
    if (!mask[p]) {
      changed[p] = 1;
      bandChangedPixels++;
    }
  }

  const changedPixels = overlapChangedPixels + bandChangedPixels;
  const changedPercent = comparablePixels > 0 ? (changedPixels / comparablePixels) * 100 : null;

  const { regions, truncated } = clusterRegions(changed, W, H, {
    tileSize: regionTileSize,
    mergeGap: regionMergeGap,
    maxRegions,
  });

  const diffPng = renderDiffPng(b, a, W, H, hMin, changed, mask);

  const result: CompareResult = {
    algorithmVersion: ALGORITHM_VERSION,
    config: { threshold, includeAA, regionTileSize, regionMergeGap, maxRegions, maskCount: masks.length },
    baseline,
    current,
    canvas: { width: W, height: H },
    dimensionChanged: a.height !== b.height,
    totalPixels: total,
    maskedPixels,
    comparablePixels,
    overlapChangedPixels,
    bandChangedPixels,
    changedPixels,
    changedPercent,
    allMasked: comparablePixels === 0,
    regions,
    regionsTruncated: truncated,
    denominatorDefinition: DENOMINATOR_DEFINITION,
    diffPng,
  };
  return { kind: "COMPARED", result };
}

/** Visual diff: faded greyscale of current (or baseline in removed band), red changes, grey masks. */
function renderDiffPng(
  cur: PNG,
  base: PNG,
  W: number,
  H: number,
  hMin: number,
  changed: Uint8Array,
  mask: Uint8Array,
): Buffer {
  const out = new PNG({ width: W, height: H });
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = y * W + x;
      const o = p * 4;
      const src = y < cur.height ? cur : base;
      const so = (y * W + x) * 4;
      const r = src.data[so]!;
      const g = src.data[so + 1]!;
      const bl = src.data[so + 2]!;
      const lum = 0.299 * r + 0.587 * g + 0.114 * bl;
      const faded = Math.round(255 - (255 - lum) * 0.25);
      let R = faded,
        G = faded,
        B = faded;
      if (mask[p]) {
        // diagonal hatch for masked area
        const hatch = ((x + y) >> 3) % 2 === 0;
        R = G = B = hatch ? 170 : 200;
      } else if (changed[p]) {
        if (y >= hMin) {
          R = 244;
          G = 114;
          B = 182; // band: added/removed area
        } else {
          R = 215;
          G = 25;
          B = 32;
        }
      }
      out.data[o] = R;
      out.data[o + 1] = G;
      out.data[o + 2] = B;
      out.data[o + 3] = 255;
    }
  }
  return PNG.sync.write(out);
}
