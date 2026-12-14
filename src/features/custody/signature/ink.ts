export interface Bitmap { width: number; height: number; data: Uint8ClampedArray }
export interface Rect { x0: number; y0: number; x1: number; y1: number }

const MIN_CONTRAST = 25;
const MAX_CONTRAST = 70;
const LINE_SHARE = 0.6;
const LINE_CONTRAST = 20;
const LINE_REACH = 4;
const MIN_INK_SHARE = 0.003;
const MIN_INK_PIXELS = 40;
const MIN_SPREAD = 0.08;

const clamp = (value: number, low: number, high: number): number => Math.max(low, Math.min(high, value));

function luminance(bitmap: Bitmap, x: number, y: number): number {
  const i = (y * bitmap.width + x) * 4;
  return 0.299 * (bitmap.data[i] ?? 255) + 0.587 * (bitmap.data[i + 1] ?? 255) + 0.114 * (bitmap.data[i + 2] ?? 255);
}

function clip(bitmap: Bitmap, rect: Rect): Rect {
  return {
    x0: clamp(Math.round(rect.x0), 0, bitmap.width), y0: clamp(Math.round(rect.y0), 0, bitmap.height),
    x1: clamp(Math.round(rect.x1), 0, bitmap.width), y1: clamp(Math.round(rect.y1), 0, bitmap.height),
  };
}

function inkLevel(bitmap: Bitmap, rect: Rect): number {
  const values: number[] = [];
  const step = Math.max(1, Math.floor(Math.min(rect.x1 - rect.x0, rect.y1 - rect.y0) / 60));
  for (let y = rect.y0; y < rect.y1; y += step) for (let x = rect.x0; x < rect.x1; x += step) values.push(luminance(bitmap, x, y));
  values.sort((a, b) => a - b);
  const paper = values[Math.floor(values.length * 0.8)] ?? 255;
  const noise = (paper - (values[Math.floor(values.length * 0.5)] ?? paper)) / 0.84;
  return paper - clamp(noise * 4, MIN_CONTRAST, MAX_CONTRAST);
}

const TILT = 0.02;
const STRETCHES = 8;
const STRETCHES_NEEDED = 6;

const at = (bitmap: Bitmap, x: number, y: number): number => luminance(bitmap, clamp(x, 0, bitmap.width - 1), clamp(y, 0, bitmap.height - 1));

function columnIsLine(bitmap: Bitmap, x: number, from: number, to: number): boolean {
  let n = 0;
  for (let y = from; y <= to; y++) if (at(bitmap, x, y) < Math.max(at(bitmap, x - LINE_REACH, y), at(bitmap, x + LINE_REACH, y)) - LINE_CONTRAST) n++;
  return n >= (to - from + 1) * LINE_SHARE;
}

function stretchIsLine(bitmap: Bitmap, y: number, from: number, to: number): boolean {
  let n = 0;
  for (let x = from; x <= to; x++) if (at(bitmap, x, y) < Math.max(at(bitmap, x, y - LINE_REACH), at(bitmap, x, y + LINE_REACH)) - LINE_CONTRAST) n++;
  return n >= (to - from + 1) * LINE_SHARE;
}

function rowIsLine(bitmap: Bitmap, y: number, from: number, to: number, drift: number): boolean {
  const width = to - from + 1;
  const stretches = Math.max(1, Math.min(STRETCHES, Math.floor(width / 12)));
  const needed = Math.ceil(stretches * (STRETCHES_NEEDED / STRETCHES));
  let hit = 0;
  for (let k = 0; k < stretches; k++) {
    const x0 = from + Math.floor((width * k) / stretches);
    const x1 = from + Math.floor((width * (k + 1)) / stretches) - 1;
    for (let d = -drift; d <= drift; d++) if (stretchIsLine(bitmap, y + d, x0, x1)) { hit++; break; }
  }
  return hit >= needed;
}

function findRow(bitmap: Bitmap, start: number, end: number, from: number, to: number): number | null {
  const step = end >= start ? 1 : -1;
  for (const drift of [1, Math.max(2, Math.round((to - from) * TILT))]) {
    for (let y = start; step > 0 ? y <= end : y >= end; y += step) if (rowIsLine(bitmap, y, from, to, drift)) return y;
  }
  return null;
}

export function cellOf(bitmap: Bitmap, text: Rect, limit: { width: number; height: number }): Rect {
  const height = text.y1 - text.y0;
  const bandTop = clamp(Math.round(text.y0 - height * 0.75), 0, bitmap.height - 1);
  const bandBottom = clamp(Math.round(text.y1 + height * 0.75), 0, bitmap.height - 1);
  const left = clamp(Math.round(text.x0), 0, bitmap.width - 1);
  const right = clamp(Math.round(text.x1), 0, bitmap.width - 1);
  const minX = clamp(Math.round(text.x0 - limit.width), 0, bitmap.width - 1);
  const maxX = clamp(Math.round(text.x1 + limit.width), 0, bitmap.width - 1);
  let x0 = minX;
  for (let x = left; x >= minX; x--) if (columnIsLine(bitmap, x, bandTop, bandBottom)) { x0 = x + 1; break; }
  let x1 = maxX;
  for (let x = right; x <= maxX; x++) if (columnIsLine(bitmap, x, bandTop, bandBottom)) { x1 = x; break; }

  const minY = clamp(Math.round(text.y0 - limit.height), 0, bitmap.height - 1);
  const maxY = clamp(Math.round(text.y1 + limit.height), 0, bitmap.height - 1);
  const top = findRow(bitmap, clamp(Math.round(text.y0), 0, bitmap.height - 1), minY, x0, x1 - 1);
  const bottom = findRow(bitmap, clamp(Math.round(text.y1), 0, bitmap.height - 1), maxY, x0, x1 - 1);
  return { x0, x1, y0: top === null ? minY : top + 1, y1: bottom === null ? maxY : bottom };
}

export function cellBelow(bitmap: Bitmap, cell: Rect, limitHeight: number): Rect {
  const from = cell.x0;
  const to = cell.x1 - 1;
  const drift = Math.max(2, Math.round((to - from) * TILT));
  let y0 = clamp(Math.round(cell.y1), 0, bitmap.height - 1);
  const reach = rowIsLine(bitmap, y0, from, to, 1) ? 1 : drift;
  const thick = y0 + reach * 4 + 8;
  while (y0 < thick && y0 < bitmap.height - 1 && rowIsLine(bitmap, y0, from, to, reach)) y0++;
  const maxY = clamp(Math.round(y0 + limitHeight), 0, bitmap.height - 1);
  const least = Math.max(6, Math.round((cell.y1 - cell.y0) * 0.8));
  const bottom = findRow(bitmap, Math.min(y0 + least, maxY), maxY, from, to);
  return { x0: cell.x0, x1: cell.x1, y0, y1: bottom === null ? maxY : bottom };
}

const inside = (rects: Rect[], x: number, y: number): boolean => rects.some((r) => x >= r.x0 && x < r.x1 && y >= r.y0 && y < r.y1);

export function hasInk(bitmap: Bitmap, box: Rect, printed: Rect[] = []): boolean {
  const full = clip(bitmap, box);
  const inset = Math.max(4, Math.round(Math.min(full.x1 - full.x0, full.y1 - full.y0) * 0.06));
  const area = { x0: full.x0 + inset, y0: full.y0 + inset, x1: full.x1 - inset, y1: full.y1 - inset };
  const width = area.x1 - area.x0;
  const height = area.y1 - area.y0;
  if (width < 8 || height < 8) return false;
  const dark = inkLevel(bitmap, area);

  const rows = new Array<number>(height).fill(0);
  const columns = new Array<number>(width).fill(0);
  const marks: Array<[number, number]> = [];
  for (let y = area.y0; y < area.y1; y++) {
    for (let x = area.x0; x < area.x1; x++) {
      if (luminance(bitmap, x, y) >= dark || inside(printed, x, y)) continue;
      marks.push([x - area.x0, y - area.y0]);
      rows[y - area.y0] = (rows[y - area.y0] ?? 0) + 1;
      columns[x - area.x0] = (columns[x - area.x0] ?? 0) + 1;
    }
  }
  const lineRow = rows.map((n) => n >= width * LINE_SHARE);
  const lineColumn = columns.map((n) => n >= height * LINE_SHARE);
  const touched = new Set<number>();
  let ink = 0;
  for (const [x, y] of marks) {
    if (lineRow[y] || lineColumn[x]) continue;
    ink++;
    touched.add(x);
  }
  return ink >= Math.max(MIN_INK_PIXELS, width * height * MIN_INK_SHARE) && touched.size >= width * MIN_SPREAD;
}
