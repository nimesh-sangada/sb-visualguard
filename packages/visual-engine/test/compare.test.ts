import { describe, expect, it } from "vitest";
import { PNG } from "pngjs";
import { compareImages, classifyComparison, type CompareResult } from "../src/index.js";

function makePng(w: number, h: number, fill: [number, number, number] = [255, 255, 255], paint?: (png: PNG) => void): Buffer {
  const png = new PNG({ width: w, height: h });
  for (let i = 0; i < w * h; i++) {
    png.data[i * 4] = fill[0];
    png.data[i * 4 + 1] = fill[1];
    png.data[i * 4 + 2] = fill[2];
    png.data[i * 4 + 3] = 255;
  }
  paint?.(png);
  return PNG.sync.write(png);
}

function rect(png: PNG, x: number, y: number, w: number, h: number, c: [number, number, number]) {
  for (let yy = y; yy < y + h; yy++)
    for (let xx = x; xx < x + w; xx++) {
      const o = (yy * png.width + xx) * 4;
      png.data[o] = c[0];
      png.data[o + 1] = c[1];
      png.data[o + 2] = c[2];
      png.data[o + 3] = 255;
    }
}

function compared(a: Buffer, b: Buffer, opts = {}): CompareResult {
  const out = compareImages(a, b, opts);
  if (out.kind !== "COMPARED") throw new Error("expected COMPARED, got " + out.kind);
  return out.result;
}

describe("compareImages", () => {
  it("returns exactly 0% for identical images", () => {
    const a = makePng(200, 150, [240, 240, 240], (p) => rect(p, 20, 20, 50, 30, [10, 80, 60]));
    const r = compared(a, Buffer.from(a));
    expect(r.changedPixels).toBe(0);
    expect(r.changedPercent).toBe(0);
    expect(r.regions).toHaveLength(0);
    expect(r.comparablePixels).toBe(200 * 150);
    expect(classifyComparison(r, [], null).diffState).toBe("NO_CHANGE");
  });

  it("detects a known changed block with exact count and bounds", () => {
    const a = makePng(200, 150);
    const b = makePng(200, 150, [255, 255, 255], (p) => rect(p, 40, 60, 10, 10, [0, 0, 0]));
    const r = compared(a, b);
    expect(r.changedPixels).toBe(100);
    expect(r.changedPercent).toBeCloseTo((100 / 30000) * 100, 10);
    expect(r.regions).toHaveLength(1);
    expect(r.regions[0]).toMatchObject({ x: 40, y: 60, width: 10, height: 10, changedPixels: 100 });
  });

  it("separates distant change clusters into distinct regions", () => {
    const a = makePng(400, 300);
    const b = makePng(400, 300, [255, 255, 255], (p) => {
      rect(p, 10, 10, 20, 20, [0, 0, 0]);
      rect(p, 300, 200, 30, 10, [0, 0, 0]);
    });
    const r = compared(a, b);
    expect(r.changedPixels).toBe(400 + 300);
    expect(r.regions).toHaveLength(2);
    expect(r.regions.map((x) => x.changedPixels).sort((m, n) => m - n)).toEqual([300, 400]);
  });

  it("tracks differing heights without rescaling (added band counts as change)", () => {
    const a = makePng(100, 100, [200, 200, 200]);
    const b = makePng(100, 120, [200, 200, 200]);
    const r = compared(a, b);
    expect(r.canvas).toEqual({ width: 100, height: 120 });
    expect(r.dimensionChanged).toBe(true);
    expect(r.overlapChangedPixels).toBe(0);
    expect(r.bandChangedPixels).toBe(100 * 20);
    expect(r.comparablePixels).toBe(100 * 120);
    expect(r.changedPercent).toBeCloseTo((2000 / 12000) * 100, 10);
    expect(r.baseline).toEqual({ width: 100, height: 100 });
    expect(r.current).toEqual({ width: 100, height: 120 });
    const d = PNG.sync.read(r.diffPng);
    expect([d.width, d.height]).toEqual([100, 120]);
  });

  it("masks exclude exactly the masked pixels from numerator and denominator", () => {
    const a = makePng(100, 100);
    const b = makePng(100, 100, [255, 255, 255], (p) => {
      rect(p, 10, 10, 10, 10, [0, 0, 0]); // masked
      rect(p, 60, 60, 5, 5, [0, 0, 0]); // not masked
    });
    const r = compared(a, b, { masks: [{ x: 5, y: 5, width: 20, height: 20 }] });
    expect(r.maskedPixels).toBe(400);
    expect(r.comparablePixels).toBe(10000 - 400);
    expect(r.changedPixels).toBe(25);
    expect(r.changedPercent).toBeCloseTo((25 / 9600) * 100, 10);
  });

  it("overlapping masks use the union (no double counting) and are clamped to the canvas", () => {
    const a = makePng(50, 50);
    const r = compared(a, Buffer.from(a), {
      masks: [
        { x: 0, y: 0, width: 20, height: 20 },
        { x: 10, y: 10, width: 20, height: 20 },
        { x: 40, y: 40, width: 100, height: 100 },
      ],
    });
    expect(r.maskedPixels).toBe(400 + 400 - 100 + 100);
  });

  it("all-masked comparison is never a pass", () => {
    const a = makePng(30, 30);
    const b = makePng(30, 30, [0, 0, 0]);
    const r = compared(a, b, { masks: [{ x: 0, y: 0, width: 30, height: 30 }] });
    expect(r.allMasked).toBe(true);
    expect(r.changedPercent).toBeNull();
    expect(classifyComparison(r, [], null).diffState).toBe("ALL_MASKED");
  });

  it("rejects incompatible widths instead of resizing", () => {
    const out = compareImages(makePng(390, 100), makePng(768, 100));
    expect(out.kind).toBe("INCOMPATIBLE");
  });

  it("does not count anti-aliasing-free tiny colour noise below threshold", () => {
    const a = makePng(50, 50, [100, 100, 100]);
    const b = makePng(50, 50, [101, 101, 101]);
    expect(compared(a, b).changedPixels).toBe(0);
  });

  it("small change touching a critical element still requires review", () => {
    const a = makePng(400, 400);
    const b = makePng(400, 400, [255, 255, 255], (p) => rect(p, 100, 100, 4, 4, [0, 0, 0]));
    const r = compared(a, b);
    expect(r.changedPercent!).toBeLessThan(0.1);
    const snap = {
      collectorVersion: "t",
      viewport: { width: 400, height: 400 },
      document: { scrollWidth: 400, scrollHeight: 400, clientWidth: 400 },
      elements: [
        {
          sig: "#cta", selector: "#cta", tag: "button", rect: { x: 90, y: 90, width: 60, height: 30 }, visible: true,
          position: "static", zIndex: "auto", overflowX: "visible", display: "block", opacity: "1", fontSize: "16px",
          fontFamily: "x", color: "", backgroundColor: "", interactive: true, critical: true, required: false,
          scrollWidth: 60, clientWidth: 60,
        },
      ],
      required: [],
      masks: [],
      truncated: false,
    };
    const c = classifyComparison(r, [], snap);
    expect(c.criticalRegionTouched).toBe(true);
    expect(c.diffState).toBe("NEEDS_REVIEW");
    expect(c.findings.find((f) => f.type === "VISUAL_CHANGE")?.severity).toBe("MEDIUM");
  });
});
