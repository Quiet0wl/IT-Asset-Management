import { describe, expect, it } from 'vitest';
import { placePopover } from './usePopoverPosition';

const SCREEN = { width: 1000, height: 600 };
const SIZE = { width: 240, height: 200 };
const button = (left: number, top: number, width = 20, height = 20) => ({ left, top, right: left + width, bottom: top + height });

describe('placePopover', () => {
  it('opens under the button, from its left edge in English and its right edge in Arabic', () => {
    expect(placePopover(button(100, 100), SIZE, SCREEN, false)).toEqual({ left: 100, top: 124, up: false, maxHeight: 468 });
    expect(placePopover(button(500, 100), SIZE, SCREEN, true).left).toBe(280);
  });

  it('lines up with the other edge when asked for the end', () => {
    expect(placePopover(button(500, 100), SIZE, SCREEN, false, { align: 'end' }).left).toBe(280);
    expect(placePopover(button(500, 100), SIZE, SCREEN, true, { align: 'end' }).left).toBe(500);
  });

  it('never passes an edge of the screen, in either direction', () => {
    expect(placePopover(button(960, 100), SIZE, SCREEN, false).left).toBe(752);
    expect(placePopover(button(20, 100), SIZE, SCREEN, true).left).toBe(8);
    expect(placePopover(button(970, 100), SIZE, SCREEN, false, { align: 'center' }).left).toBe(752);
    expect(placePopover(button(100, 100), { width: 1200, height: 200 }, SCREEN, false).left).toBe(8);
  });

  it('opens above the button when there is no room under it and more above', () => {
    expect(placePopover(button(100, 540), SIZE, SCREEN, false, { gap: 6 })).toEqual({ left: 100, top: 534, up: true, maxHeight: 526 });
    expect(placePopover(button(100, 540), { width: 240, height: 20 }, SCREEN, false).up).toBe(false);
  });

  it('opens above when asked to, unless only the room under the button is enough', () => {
    expect(placePopover(button(100, 300), SIZE, SCREEN, false, { direction: 'up' }).up).toBe(true);
    expect(placePopover(button(100, 40), SIZE, SCREEN, false, { direction: 'up' }).up).toBe(false);
  });

  it('is no taller than the room it has, nor than the most it may be', () => {
    expect(placePopover(button(100, 400), { width: 240, height: 900 }, SCREEN, false, { maxHeight: 320 })).toMatchObject({ up: true, maxHeight: 320 });
    expect(placePopover(button(100, 250), { width: 240, height: 900 }, SCREEN, false).maxHeight).toBe(318);
  });
});
