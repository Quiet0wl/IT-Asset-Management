export interface Box { x0: number; y0: number; x1: number; y1: number }

export interface GlyphShape {
  flatTop: number;
  stem: number;
  start: number;
  rightDrop: number;
}

const INK = 128;

export function glyphShape(grey: Uint8ClampedArray, width: number, box: Box): GlyphShape | null {
  const height = Math.floor(grey.length / width);
  const ink = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < width && y < height && (grey[y * width + x] ?? 255) < INK;
  let left = Infinity;
  let right = -Infinity;
  let top = Infinity;
  let bottom = -Infinity;
  for (let y = Math.floor(box.y0); y < box.y1; y++) {
    for (let x = Math.floor(box.x0); x < box.x1; x++) {
      if (!ink(x, y)) continue;
      left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
    }
  }
  if (right <= left || bottom <= top) return null;
  const w = right - left + 1;
  const h = bottom - top + 1;
  const dropAt = (x: number): number => { let y = top; while (y <= bottom && !ink(x, y)) y++; return (y - top) / h; };
  const startAt = (y: number): number => { let x = left; while (x <= right && !ink(x, y)) x++; return (x - left) / w; };
  const share = (from: number, to: number, hit: (at: number) => boolean): number => {
    let hits = 0;
    for (let at = from; at < to; at++) if (hit(at)) hits++;
    return hits / Math.max(1, to - from);
  };
  const mean = (from: number, to: number, value: (at: number) => number): number => {
    let sum = 0;
    for (let at = from; at < to; at++) sum += value(at);
    return sum / Math.max(1, to - from);
  };
  return {
    flatTop: share(left, left + Math.max(1, Math.round(w * 0.5)), (x) => dropAt(x) <= 0.06),
    stem: share(top, top + Math.max(1, Math.round(h * 0.3)), (y) => startAt(y) <= 0.15),
    start: startAt(top + Math.round(h * 0.03)),
    rightDrop: mean(left + Math.floor(w * 0.72), Math.max(left + Math.floor(w * 0.72) + 1, left + Math.ceil(w * 0.92)), dropAt),
  };
}
