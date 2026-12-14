import bidiFactory from 'bidi-js';

const bidi = bidiFactory();
const ARABIC = /[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/;
const NEUTRAL = /[\s\p{P}\p{S}]/u;

export type Direction = 'ltr' | 'rtl' | 'auto';

export interface Range {
  start: number;
  end: number;
  level: number;
}

export const hasArabic = (text: string): boolean => ARABIC.test(text);

export function embeddingLevels(text: string, dir: Direction): Uint8Array {
  return bidi.getEmbeddingLevels(text, dir === 'auto' ? undefined : dir).levels;
}

export function paragraphIsRtl(text: string, dir: Direction): boolean {
  if (dir !== 'auto') return dir === 'rtl';
  return (bidi.getEmbeddingLevels(text).paragraphs[0]?.level ?? 0) % 2 === 1;
}

export function levelRuns(levels: Uint8Array, start: number, end: number): Range[] {
  const out: Range[] = [];
  let runStart = start;
  for (let i = start + 1; i <= end; i++) {
    if (i === end || levels[i] !== levels[runStart]) {
      out.push({ start: runStart, end: i, level: levels[runStart] ?? 0 });
      runStart = i;
    }
  }
  return out;
}

export function fontRuns(text: string, range: Range): Range[] {
  const out: Range[] = [];
  let runStart = range.start;
  let arabic: boolean | null = null;
  for (let i = range.start; i < range.end; i++) {
    const ch = text[i] ?? '';
    const isArabic = ARABIC.test(ch) ? true : NEUTRAL.test(ch) ? null : false;
    if (isArabic === null) continue;
    if (arabic === null) { arabic = isArabic; continue; }
    if (isArabic !== arabic) {
      out.push({ ...range, start: runStart, end: i });
      runStart = i;
      arabic = isArabic;
    }
  }
  out.push({ ...range, start: runStart, end: range.end });
  return out;
}

export const runIsArabic = (text: string, range: Range): boolean => ARABIC.test(text.slice(range.start, range.end));

export function visualOrder<T extends { level: number }>(runs: T[]): T[] {
  const out = [...runs];
  if (!out.length) return out;
  const max = Math.max(...out.map((r) => r.level));
  const min = Math.min(...out.map((r) => r.level));
  const lowestOdd = min % 2 === 1 ? min : min + 1;
  for (let level = max; level >= lowestOdd; level--) {
    let i = 0;
    while (i < out.length) {
      if ((out[i]?.level ?? 0) < level) { i++; continue; }
      let j = i;
      while (j < out.length && (out[j]?.level ?? 0) >= level) j++;
      out.splice(i, j - i, ...out.slice(i, j).reverse());
      i = j;
    }
  }
  return out;
}
