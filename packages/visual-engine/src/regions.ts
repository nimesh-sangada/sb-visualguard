import type { DiffRegion } from "./types";

interface Box {
  x0: number;
  y0: number;
  x1: number; // exclusive
  y1: number; // exclusive
  count: number;
}

/**
 * Group changed pixels into rectangular regions using tile-level connected components
 * (8-neighbourhood) followed by gap-based merging. Bounds are exact pixel bounds.
 */
export function clusterRegions(
  changed: Uint8Array,
  width: number,
  height: number,
  opts: { tileSize: number; mergeGap: number; maxRegions: number },
): { regions: DiffRegion[]; truncated: number } {
  const ts = Math.max(1, Math.floor(opts.tileSize));
  const gw = Math.ceil(width / ts);
  const gh = Math.ceil(height / ts);
  const tCount = new Int32Array(gw * gh);
  const tx0 = new Int32Array(gw * gh).fill(2 ** 30);
  const ty0 = new Int32Array(gw * gh).fill(2 ** 30);
  const tx1 = new Int32Array(gw * gh).fill(-1);
  const ty1 = new Int32Array(gw * gh).fill(-1);

  for (let y = 0; y < height; y++) {
    const row = y * width;
    const ty = (y / ts) | 0;
    for (let x = 0; x < width; x++) {
      if (!changed[row + x]) continue;
      const t = ty * gw + ((x / ts) | 0);
      tCount[t]!++;
      if (x < tx0[t]!) tx0[t] = x;
      if (y < ty0[t]!) ty0[t] = y;
      if (x > tx1[t]!) tx1[t] = x;
      if (y > ty1[t]!) ty1[t] = y;
    }
  }

  const visited = new Uint8Array(gw * gh);
  let boxes: Box[] = [];
  const stack: number[] = [];
  for (let t = 0; t < gw * gh; t++) {
    if (!tCount[t] || visited[t]) continue;
    const box: Box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity, count: 0 };
    stack.push(t);
    visited[t] = 1;
    while (stack.length) {
      const c = stack.pop()!;
      box.count += tCount[c]!;
      box.x0 = Math.min(box.x0, tx0[c]!);
      box.y0 = Math.min(box.y0, ty0[c]!);
      box.x1 = Math.max(box.x1, tx1[c]! + 1);
      box.y1 = Math.max(box.y1, ty1[c]! + 1);
      const cx = c % gw;
      const cy = (c / gw) | 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue;
          const n = ny * gw + nx;
          if (tCount[n] && !visited[n]) {
            visited[n] = 1;
            stack.push(n);
          }
        }
      }
    }
    boxes.push(box);
  }

  // Merge boxes closer than mergeGap (repeat until stable).
  const gap = opts.mergeGap;
  let merged = true;
  while (merged && boxes.length > 1) {
    merged = false;
    const next: Box[] = [];
    const used = new Uint8Array(boxes.length);
    for (let i = 0; i < boxes.length; i++) {
      if (used[i]) continue;
      const cur = { ...boxes[i]! };
      for (let j = i + 1; j < boxes.length; j++) {
        if (used[j]) continue;
        const o = boxes[j]!;
        const near =
          o.x0 <= cur.x1 + gap && o.x1 + gap >= cur.x0 && o.y0 <= cur.y1 + gap && o.y1 + gap >= cur.y0;
        if (near) {
          cur.x0 = Math.min(cur.x0, o.x0);
          cur.y0 = Math.min(cur.y0, o.y0);
          cur.x1 = Math.max(cur.x1, o.x1);
          cur.y1 = Math.max(cur.y1, o.y1);
          cur.count += o.count;
          used[j] = 1;
          merged = true;
        }
      }
      next.push(cur);
    }
    boxes = next;
  }

  boxes.sort((p, q) => q.count - p.count);
  const kept = boxes.slice(0, opts.maxRegions);
  const regions: DiffRegion[] = kept
    .sort((p, q) => p.y0 - q.y0 || p.x0 - q.x0)
    .map((b, index) => ({
      index,
      x: b.x0,
      y: b.y0,
      width: b.x1 - b.x0,
      height: b.y1 - b.y0,
      changedPixels: b.count,
    }));
  return { regions, truncated: Math.max(0, boxes.length - kept.length) };
}

export function rectsIntersect(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}
