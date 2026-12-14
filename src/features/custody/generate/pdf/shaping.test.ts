import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { embeddingLevels, fontRuns, levelRuns, paragraphIsRtl, visualOrder } from './bidi';
import { Shaper } from './shaper';

const fontPath = fileURLToPath(new URL('../../../../../public/fonts/IBMPlexSansArabic-Regular.ttf', import.meta.url));

describe('HarfBuzz shaping', () => {
  it('joins Arabic letters into contextual forms and returns them in visual order', async () => {
    const shaper = new Shaper(new Uint8Array(await readFile(fontPath)));
    const isolated = ['س', 'ل', 'ا', 'م'].map((ch) => shaper.shape(ch, true)[0]!.gid);
    const word = shaper.shape('سلام', true);
    expect(word.map((g) => g.cluster)).toEqual([3, 1, 0]);
    expect(word[2]!.gid).not.toBe(isolated[0]);
    expect(word.every((g) => g.ax > 0)).toBe(true);
    const marks = shaper.shape('وبتحمّلي', true);
    expect(marks.some((g) => g.dx !== 0 || g.dy !== 0)).toBe(true);
  });
});

describe('bidi ordering', () => {
  it('keeps numbers and Latin words left-to-right inside an Arabic paragraph', () => {
    const text = 'س.ت: 1010000000، طريق (Lamsa) الملك';
    expect(paragraphIsRtl(text, 'auto')).toBe(true);
    const runs = levelRuns(embeddingLevels(text, 'rtl'), 0, text.length);
    const digits = runs.find((r) => text.slice(r.start, r.end).includes('1010000000'));
    expect(digits?.level).toBe(2);
    const visual = visualOrder(runs);
    expect(visual[0]).toBe(runs[runs.length - 1]);
  });

  it('puts Arabic words of a Latin paragraph into one right-to-left run', () => {
    const text = 'Signature / التوقيع:';
    const runs = levelRuns(embeddingLevels(text, 'ltr'), 0, text.length);
    expect(runs.map((r) => [text.slice(r.start, r.end), r.level])).toEqual([['Signature / ', 0], ['التوقيع', 1], [':', 0]]);
    expect(visualOrder(runs).map((r) => r.level)).toEqual([0, 1, 0]);
  });

  it('splits a run into Arabic and Latin font pieces, leaving neutrals with the preceding letters', () => {
    const text = 'الموديل / Model 27UQ850';
    const pieces = fontRuns(text, { start: 0, end: text.length, level: 0 }).map((r) => text.slice(r.start, r.end));
    expect(pieces).toEqual(['الموديل / ', 'Model 27UQ850']);
  });
});
