import { isArabic } from '@/i18n/language';
import { t } from '@/i18n/translate';
import type { GlyphShape } from './glyph-shape';

export interface Glyph { text: string; confidence: number; width: number; height: number; shape?: GlyphShape | null }

export interface SettledSerial {
  serial: string;
  doubts: string[];
}

const O_WIDTH = 1.2;
const ZERO_WIDTH = 1.1;
const SURE = 90;
const BY_SHAPE: Record<string, (shape: GlyphShape) => string | null> = {};
const pair = (a: string, b: string, decide: (shape: GlyphShape) => string | null): void => { BY_SHAPE[a] = decide; BY_SHAPE[b] = decide; };
pair('B', '8', (s) => (s.flatTop >= 0.85 ? 'B' : s.flatTop <= 0.75 ? '8' : null));
pair('I', '1', (s) => (s.flatTop >= 0.9 ? 'I' : s.flatTop <= 0.6 ? '1' : null));
pair('Z', '2', (s) => (s.rightDrop <= 0.02 ? 'Z' : s.rightDrop >= 0.05 ? '2' : null));
const stemmed = (s: GlyphShape): number => s.stem - 2 * s.start;
pair('5', 'S', (s) => (stemmed(s) >= 0.46 ? '5' : stemmed(s) >= 0.1 && stemmed(s) <= 0.38 ? 'S' : null));
const WIDTH_DIGIT = /[2-9]/;
const LOOK_ALIKE: Record<string, string> = { O: '0', 0: 'O', I: '1', 1: 'I', S: '5', 5: 'S', B: '8', 8: 'B', Z: '2', 2: 'Z', G: '6', 6: 'G' };

const proportion = (glyph: Glyph): number => (glyph.height > 0 ? glyph.width / glyph.height : 0);
const median = (values: number[]): number | null => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? null;
};
const ordinal = (n: number): string => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
const name = (char: string): string => (/\d/.test(char) ? t('the digit {char}', { char }) : t('the letter {char}', { char }));

export function settleSerial(glyphs: Glyph[], page: Glyph[], apple: boolean): SettledSerial {
  const digit = median(glyphs.filter((g) => WIDTH_DIGIT.test(g.text)).map(proportion)) ?? median(page.filter((g) => WIDTH_DIGIT.test(g.text)).map(proportion));
  const doubts: string[] = [];
  const serial = glyphs.map((glyph, i) => {
    const char = glyph.text === 'l' ? 'I' : glyph.text.toUpperCase();
    const doubt = (other: string) => { doubts.push(t('the {position} character is read as {read} and could be {other}', { position: isArabic() ? i + 1 : ordinal(i + 1), read: name(char), other: name(other) })); };
    if (char === 'O' || char === '0') {
      if (apple) return '0';
      const wide = digit ? proportion(glyph) / digit : null;
      if (wide !== null && wide >= O_WIDTH) return 'O';
      if (wide !== null && wide <= ZERO_WIDTH) return '0';
      doubt(LOOK_ALIKE[char] ?? '');
      return char;
    }
    const other = LOOK_ALIKE[char];
    const seen = glyph.shape ? BY_SHAPE[char]?.(glyph.shape) ?? null : null;
    if (seen) return seen;
    if (other && (glyph.confidence < SURE || (glyph.shape && BY_SHAPE[char]))) doubt(other);
    return char;
  }).join('');
  return { serial, doubts };
}

export function settleUnmeasured(serial: string, apple: boolean): SettledSerial {
  return settleSerial([...serial].map((text) => ({ text, confidence: 100, width: 0, height: 0 })), [], apple);
}

export function doubtSentence(doubts: string[]): string | null {
  return doubts.length ? t('Check against the photo: {doubts}.', { doubts: doubts.join(isArabic() ? '؛ ' : '; ') }) : null;
}

const MAX_VARIANTS = 64;

export function lookAlikeKeys(key: string): string[] {
  let keys = [key];
  const vary = (chars: string): void => {
    [...key].forEach((char, i) => {
      const other = chars.includes(char) ? LOOK_ALIKE[char] : undefined;
      if (!other || keys.length * 2 > MAX_VARIANTS) return;
      keys = keys.flatMap((k) => [k, k.slice(0, i) + other + k.slice(i + 1)]);
    });
  };
  vary('O0I1');
  vary('S5B8Z2G6');
  return keys;
}
