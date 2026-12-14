import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import fontkit from '@pdf-lib/fontkit';
import { describe, expect, it } from 'vitest';
import { Shaper } from './shaper';
import { subsetTrueType } from './ttf-subset';

interface ParsedFont { numGlyphs: number; hmtx: { metrics: { get(id: number): { advanceWidth: number } } }; getGlyph(id: number): { path: { commands: unknown[] } } }

const fontsDir = new URL('../../../../../public/fonts/', import.meta.url);

describe('subsetTrueType', () => {
  it('keeps the shaped Arabic and Latin glyphs intact with their advances', async () => {
    for (const file of ['IBMPlexSansArabic-Regular.ttf', 'IBMPlexSans-Bold.ttf', 'IBMPlexMono-Regular.ttf']) {
      const bytes = new Uint8Array(await readFile(fileURLToPath(new URL(file, fontsDir))));
      const text = file.includes('Arabic') ? 'أقر باستلامي العهدة الموضحة أعلاه وبتحمّلي مسؤوليتها، (Lamsa) 2026' : 'ASSET ACKNOWLEDGEMENT Form No. NUKHBAWI-2026-0007 é';
      const gids = [...new Set(new Shaper(bytes).shape(text, file.includes('Arabic')).map((g) => g.gid))];
      const { bytes: out, map } = subsetTrueType(bytes, gids);
      const original = fontkit.create(bytes) as unknown as ParsedFont;
      const subset = fontkit.create(out) as unknown as ParsedFont;
      expect(subset.numGlyphs).toBeGreaterThanOrEqual(gids.length + 1);
      expect(out.length).toBeLessThan(bytes.length / 4);
      for (const gid of gids) {
        const id = map.get(gid)!;
        expect(id).toBeGreaterThan(0);
        expect(subset.getGlyph(id).path.commands).toEqual(original.getGlyph(gid).path.commands);
        expect(subset.hmtx.metrics.get(id).advanceWidth).toBe(original.hmtx.metrics.get(gid).advanceWidth);
      }
    }
  });
});
