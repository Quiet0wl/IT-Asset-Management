import { describe, expect, it } from 'vitest';
import type { GlyphShape } from './glyph-shape';
import { doubtSentence, lookAlikeKeys, settleSerial, settleUnmeasured, type Glyph } from './serial-look';

const glyphs = (text: string, widths: Record<number, number> = {}, confidence = 98): Glyph[] =>
  [...text].map((char, i) => ({ text: char, confidence, height: 29, width: widths[i] ?? (/\d/.test(char) ? 19 : /[OQCDG]/.test(char) ? 28 : char === 'I' ? 5 : 23) }));
const PAGE = glyphs('A3113 8611');

describe('settling a serial number', () => {
  it('reads a round character as narrow as the digits as a zero, and a wider one as the letter O', () => {
    expect(settleSerial(glyphs('C02XO8', { 4: 19 }), [], false)).toEqual({ serial: 'C02X08', doubts: [] });
    expect(settleSerial(glyphs('C02X08', { 4: 28 }), [], false)).toEqual({ serial: 'C02XO8', doubts: [] });
  });

  it('takes the width of a digit from the rest of the photo when the serial has none to compare with', () => {
    expect(settleSerial(glyphs('FVFSAMPLEO1X', { 9: 19 }), PAGE, false).serial).toBe('FVFSAMPLE01X');
    expect(settleSerial(glyphs('FVFSAMPLEO1X', { 9: 28 }), PAGE, false).serial).toBe('FVFSAMPLEO1X');
  });

  it('keeps what was read and says so when the shape cannot tell', () => {
    const noDigits = settleSerial(glyphs('ABOX'), [], false);
    expect(noDigits).toEqual({ serial: 'ABOX', doubts: ['the 3rd character is read as the letter O and could be the digit 0'] });
    const between = settleSerial(glyphs('7X0', { 2: 22 }), [], false);
    expect(between.serial).toBe('7X0');
    expect(doubtSentence(between.doubts)).toBe('Check against the photo: the 3rd character is read as the digit 0 and could be the letter O.');
  });

  it('knows an Apple serial number has no letter O', () => {
    expect(settleSerial(glyphs('FVFOO1X', { 3: 28, 4: 28 }), [], true)).toEqual({ serial: 'FVF001X', doubts: [] });
    expect(settleUnmeasured('c02o0x', true)).toEqual({ serial: 'C0200X', doubts: [] });
  });

  it('settles B and 8, I and 1, Z and 2, 5 and S by the drawn shape when it is clear, and marks them when it is not', () => {
    const shaped = (text: string, shape: Partial<GlyphShape>): Glyph => ({ text, confidence: 98, width: 19, height: 29, shape: { flatTop: 0.6, stem: 0.5, start: 0.3, rightDrop: 0.1, ...shape } });
    expect(settleSerial([shaped('8', { flatTop: 1 }), shaped('1', { flatTop: 1 }), shaped('2', { rightDrop: 0 }), shaped('S', { stem: 1, start: 0.07 })], [], false)).toEqual({ serial: 'BIZ5', doubts: [] });
    expect(settleSerial([shaped('B', { flatTop: 0.6 }), shaped('I', { flatTop: 0.3 }), shaped('Z', { rightDrop: 0.09 }), shaped('5', { stem: 0.72, start: 0.24 })], [], false)).toEqual({ serial: '812S', doubts: [] });
    const unclear = settleSerial([shaped('B', { flatTop: 0.8 }), shaped('S', { stem: 0.7, start: 0.14 })], [], false);
    expect(unclear.serial).toBe('BS');
    expect(unclear.doubts).toEqual(['the 1st character is read as the letter B and could be the digit 8', 'the 2nd character is read as the letter S and could be the digit 5']);
  });

  it('reports the other look-alikes only when the recogniser was unsure of them', () => {
    expect(settleSerial(glyphs('S5B8Z2G6I1'), [], false).doubts).toEqual([]);
    const unsure = settleSerial([...glyphs('AB'), { text: '5', confidence: 71, width: 19, height: 29 }, { text: 'l', confidence: 80, width: 5, height: 29 }], [], false);
    expect(unsure.serial).toBe('AB5I');
    expect(unsure.doubts).toEqual(['the 3rd character is read as the digit 5 and could be the letter S', 'the 4th character is read as the letter I and could be the digit 1']);
  });

  it('marks every 0 and O of a serial that could not be measured', () => {
    expect(settleUnmeasured('pf0x', false)).toEqual({ serial: 'PF0X', doubts: ['the 3rd character is read as the digit 0 and could be the letter O'] });
    expect(doubtSentence([])).toBeNull();
  });
});

describe('look-alike serial keys', () => {
  it('lists the key with its look-alike characters read the other way', () => {
    expect(lookAlikeKeys('ACX')).toEqual(['ACX']);
    expect(lookAlikeKeys('C02XK1R2JGHS')).toContain('C02XK1R2JGH5');
    expect(lookAlikeKeys('A0X')).toEqual(['A0X', 'AOX']);
    expect(lookAlikeKeys('A0B')).toEqual(['A0B', 'A08', 'AOB', 'AO8']);
    expect(lookAlikeKeys('O1').sort()).toEqual(['01', '0I', 'O1', 'OI']);
    expect(lookAlikeKeys('FVFSAMPLEO1X')).toContain('FVFSAMPLE01X');
  });

  it('stops at sixty-four keys', () => {
    const keys = lookAlikeKeys('0000000000');
    expect(keys).toHaveLength(64);
    expect(keys[0]).toBe('0000000000');
  });
});
