import type { DocumentKind } from '@/data/types';
import { cellBelow, cellOf, type Bitmap, type Rect } from './ink';

export interface PageWord extends Rect { text: string }

interface LabelSpec {
  words: string[];
  exact: boolean;
  notAfter?: string;
  notBefore?: string;
  row?: { others: string[]; other: string };
  box: 'below' | 'around';
}

export const EMPLOYEE_LABEL: Record<DocumentKind, LabelSpec> = {
  legacy: { words: ['employee', 'signature'], exact: false, row: { others: ['signature', 'director'], other: 'director' }, box: 'below' },
  acknowledgement: { words: ['RECEIVING', 'EMPLOYEE'], exact: true, box: 'around' },
  return: { words: ['EMPLOYEE'], exact: true, notAfter: 'IT', notBefore: 'INFORMATION', box: 'around' },
  clearance: { words: ['EMPLOYEE'], exact: true, notAfter: 'IT', notBefore: 'INFORMATION', box: 'around' },
};

const clean = (text: string): string => text.replace(/[^\p{L}\p{N}]/gu, '');
const sameLine = (a: Rect, b: Rect): boolean => Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > Math.min(a.y1 - a.y0, b.y1 - b.y0) * 0.5;
const level = (a: Rect, b: Rect): boolean => Math.abs(a.y0 + a.y1 - (b.y0 + b.y1)) / 2 <= Math.min(a.y1 - a.y0, b.y1 - b.y0) * 2.5;
const union = (rects: Rect[]): Rect => ({
  x0: Math.min(...rects.map((r) => r.x0)), y0: Math.min(...rects.map((r) => r.y0)), x1: Math.max(...rects.map((r) => r.x1)), y1: Math.max(...rects.map((r) => r.y1)),
});

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min((row[j] ?? 0) + 1, (next[j - 1] ?? 0) + 1, (row[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length] ?? 0;
}

function readingOrder(words: PageWord[]): PageWord[] {
  const lines: PageWord[][] = [];
  for (const word of [...words].sort((a, b) => a.y0 - b.y0)) {
    const line = lines.find((l) => l[0] !== undefined && sameLine(l[0], word));
    if (line) line.push(word); else lines.push([word]);
  }
  return lines.flatMap((line) => line.sort((a, b) => a.x0 - b.x0));
}

export function findLabel(words: PageWord[], spec: LabelSpec): Rect | null {
  const same = (word: string, wanted: string): boolean => {
    const [a, b] = spec.exact ? [clean(word), wanted] : [clean(word).toLowerCase(), wanted.toLowerCase()];
    return a === b || (b.length >= 6 && distance(a, b) <= (b.length >= 8 ? 2 : 1));
  };
  const ordered = readingOrder(words.filter((w) => clean(w.text)));
  const joined = spec.words.join('');
  let found: Rect | null = null;
  for (let i = 0; i < ordered.length; i++) {
    const first = ordered[i];
    if (!first) continue;
    const run = ordered.slice(i, i + spec.words.length);
    const whole = run.length === spec.words.length && run.every((w, k) => same(w.text, spec.words[k] ?? '') && sameLine(first, w));
    const size = whole ? spec.words.length : spec.words.length > 1 && same(first.text, joined) ? 1 : 0;
    if (!size) continue;
    const before = ordered[i - 1];
    const after = ordered[i + size];
    if (spec.notAfter && before && sameLine(first, before) && same(before.text, spec.notAfter)) continue;
    if (spec.notBefore && after && sameLine(first, after) && same(after.text, spec.notBefore)) continue;
    found = union(ordered.slice(i, i + size));
  }
  const row = spec.row;
  if (found || !row) return found;

  const lead = spec.words[0] ?? '';
  const tail = spec.words[spec.words.length - 1] ?? '';
  const others = ordered.filter((w) => row.others.some((o) => same(w.text, o)));
  const byLead = ordered.filter((w) => same(w.text, lead) && others.some((o) => o !== w && level(o, w))).pop();
  if (byLead) return union([byLead]);
  const last = ordered.filter((w) => same(w.text, tail)).pop();
  if (!last) return null;
  const onRow = ordered.filter((w) => level(w, last)).sort((a, b) => a.x0 - b.x0);
  const first = onRow.findIndex((w) => same(w.text, tail));
  const other = onRow.findIndex((w) => same(w.text, row.other));
  const word = other > first ? onRow[first] : undefined;
  return word ? union([word]) : null;
}

export interface EmployeeBox {
  box: Rect;
  printed: Rect[];
}

export function employeeBox(bitmap: Bitmap, words: PageWord[], kind: DocumentKind): EmployeeBox | null {
  const spec = EMPLOYEE_LABEL[kind];
  const label = findLabel(words, spec);
  if (!label) return null;
  const limit = { width: bitmap.width * 0.5, height: bitmap.height * 0.14 };
  const cell = cellOf(bitmap, label, limit);
  if (spec.box === 'below') return { box: cellBelow(bitmap, cell, limit.height), printed: [] };
  const box = { ...cell, y0: Math.max(cell.y0, label.y1 + 2) };
  const printed = words
    .filter((w) => /^signature$/i.test(clean(w.text)) && w.x0 >= box.x0 && w.x1 <= box.x1 && w.y0 >= box.y0 && w.y1 <= box.y1)
    .map((w) => ({ x0: w.x0 - 3, y0: w.y0 - 4, x1: w.x0 + (w.x1 - w.x0) * 2.4, y1: w.y1 + 4 }));
  return { box, printed };
}
