import { describe, expect, it } from 'vitest';
import { glyphShape } from './glyph-shape';

function bitmap(rows: string[]): { grey: Uint8ClampedArray; width: number } {
  const width = rows[0]?.length ?? 0;
  return { grey: Uint8ClampedArray.from(rows.join('').split('').map((c) => (c === '#' ? 0 : 255))), width };
}
const shapeOf = (rows: string[]) => {
  const { grey, width } = bitmap(rows);
  return glyphShape(grey, width, { x0: 0, y0: 0, x1: width, y1: rows.length });
};

describe('the drawn shape of a character', () => {
  it('measures a bar as flat at the top, with a stem at its left', () => {
    expect(shapeOf(['..##..', '..##..', '..##..', '..##..', '..##..', '..##..'])).toEqual({ flatTop: 1, stem: 1, start: 0, rightDrop: 0 });
  });

  it('measures a round top as starting lower at the sides', () => {
    const round = shapeOf([
      '..####..',
      '.#....#.',
      '#......#',
      '#......#',
      '#......#',
      '#......#',
      '.#....#.',
      '..####..',
    ]);
    expect(round?.flatTop).toBe(0.5);
    expect(round?.start).toBe(0.25);
    expect(round?.rightDrop).toBeGreaterThan(0.05);
  });

  it('measures a top bar that reaches the right end as a corner there', () => {
    const z = shapeOf([
      '########',
      '.....##.',
      '....##..',
      '...##...',
      '..##....',
      '.##.....',
      '########',
    ]);
    expect(z).toMatchObject({ flatTop: 1, rightDrop: 0 });
  });

  it('finds the ink inside a box that is larger than the character, and nothing in an empty one', () => {
    expect(shapeOf(['......', '.##...', '.##...', '.##...', '......'])).toEqual({ flatTop: 1, stem: 1, start: 0, rightDrop: 0 });
    expect(shapeOf(['....', '....'])).toBeNull();
  });
});
