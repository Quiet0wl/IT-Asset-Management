import { describe, expect, it } from 'vitest';
import { contrastRatio, printShade } from './color';

describe('printShade', () => {
  it('darkens every company accent until white text reads at 7:1, keeping an already dark colour', () => {
    for (const accent of ['#525252', '#E8721A', '#4A8FD4', '#8A5FC6', '#C8B800', '#C084D4', '#7DBF7A', '#D44A4A', '#C45C5C', '#3A3A48', '#7A7A8A']) {
      const shade = printShade(accent);
      expect(shade).toMatch(/^#[0-9A-F]{6}$/);
      expect(contrastRatio('#FFFFFF', shade)).toBeGreaterThanOrEqual(7);
      expect(contrastRatio(accent, shade) < 1.5 || contrastRatio('#FFFFFF', accent) < 7).toBe(true);
    }
    expect(printShade('#1E4620')).toBe('#1E4620');
  });
});
