import type { ItemKind } from '@/data/types';
import { withPhotoOcr, type OcrSymbol, type PhotoReader, type PhotoText, type PhotoWord, type Progress } from '@/features/custody/intake/ocr';
import { serialKey } from '@/lib/serials';
import { isArabic } from '@/i18n/language';
import { num, t } from '@/i18n/translate';
import { glyphShape } from './glyph-shape';
import { readLabel, type LabelReading } from './parse-label';
import { doubtSentence, settleSerial, settleUnmeasured, type Glyph } from './serial-look';

const TURNS = [0, 90, 270, 180] as const;
const ENOUGH = 6;
const LONG_SIDE = { min: 1600, max: 2400 };
const CLOSE_UP = { height: 96, most: 4 };
const BACKGROUND_SHRINK = 24;
const TEXT_SHARE = 0.0005;

export const PHOTO_ACCEPT = 'image/*';
export const PHOTO_MAX_BYTES = 25 * 1024 * 1024;

function blank(width: number, height: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('The photo could not be prepared for reading.');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return { canvas, ctx };
}

function greys(ctx: CanvasRenderingContext2D, width: number, height: number): Uint8ClampedArray {
  const px = ctx.getImageData(0, 0, width, height).data;
  const out = new Uint8ClampedArray(width * height);
  for (let i = 0; i < out.length; i++) out[i] = 0.299 * (px[i * 4] ?? 0) + 0.587 * (px[i * 4 + 1] ?? 0) + 0.114 * (px[i * 4 + 2] ?? 0);
  return out;
}

function reach(counts: Uint32Array, pixels: number): number {
  let value = 255;
  for (let seen = 0; value > 8 && (seen += counts[value] ?? 0) < pixels * TEXT_SHARE; value--);
  return value;
}

function flatten(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D): void {
  const { width, height } = canvas;
  const small = blank(width / BACKGROUND_SHRINK, height / BACKGROUND_SHRINK);
  small.ctx.imageSmoothingQuality = 'high';
  small.ctx.drawImage(canvas, 0, 0, small.canvas.width, small.canvas.height);
  const around = blank(width, height);
  around.ctx.imageSmoothingQuality = 'high';
  around.ctx.drawImage(small.canvas, 0, 0, width, height);
  const image = greys(ctx, width, height);
  const background = greys(around.ctx, width, height);

  const darker = new Uint32Array(256);
  const lighter = new Uint32Array(256);
  for (let i = 0; i < image.length; i++) {
    const differs = (image[i] ?? 0) - (background[i] ?? 0);
    if (differs < 0) darker[-differs] = (darker[-differs] ?? 0) + 1; else lighter[differs] = (lighter[differs] ?? 0) + 1;
  }
  const dark = reach(darker, image.length);
  const light = reach(lighter, image.length);
  const sign = dark >= light ? -1 : 1;
  const text = Math.max(dark, light);
  const out = ctx.createImageData(width, height);
  for (let i = 0; i < image.length; i++) {
    const stands = Math.max(0, sign * ((image[i] ?? 0) - (background[i] ?? 0)));
    const grey = 255 - Math.min(255, Math.round((stands * 255) / text));
    out.data[i * 4] = grey;
    out.data[i * 4 + 1] = grey;
    out.data[i * 4 + 2] = grey;
    out.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(out, 0, 0);
}

function prepared(photo: ImageBitmap, degrees: number): HTMLCanvasElement {
  const long = Math.max(photo.width, photo.height);
  const scale = Math.min(LONG_SIDE.max, Math.max(LONG_SIDE.min, long)) / long;
  const width = Math.round(photo.width * scale);
  const height = Math.round(photo.height * scale);
  const sideways = degrees % 180 !== 0;
  const { canvas, ctx } = blank(sideways ? height : width, sideways ? width : height);
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((degrees * Math.PI) / 180);
  ctx.drawImage(photo, -width / 2, -height / 2, width, height);
  ctx.resetTransform();
  flatten(canvas, ctx);
  return canvas;
}

function straightened(image: HTMLCanvasElement, radians: number): HTMLCanvasElement {
  if (Math.abs(radians) < 0.002) return image;
  const { canvas, ctx } = blank(image.width, image.height);
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate(radians);
  ctx.drawImage(image, -image.width / 2, -image.height / 2);
  return canvas;
}

function cutOut(image: HTMLCanvasElement, word: PhotoWord): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const height = word.y1 - word.y0;
  const margin = height * 0.4;
  const scale = Math.min(CLOSE_UP.most, CLOSE_UP.height / height);
  const cut = blank((word.x1 - word.x0 + margin * 2) * scale, (height + margin * 2) * scale);
  cut.ctx.imageSmoothingQuality = 'high';
  cut.ctx.drawImage(image, word.x0 - margin, word.y0 - margin, word.x1 - word.x0 + margin * 2, height + margin * 2, 0, 0, cut.canvas.width, cut.canvas.height);
  return cut;
}

const glyph = (symbol: OcrSymbol): Glyph => ({ text: symbol.text, confidence: symbol.confidence, width: symbol.x1 - symbol.x0, height: symbol.y1 - symbol.y0 });
const isCode = (g: Glyph): boolean => /^[A-Za-z0-9]$/.test(g.text);
const sureness = (glyphs: Glyph[]): number => (glyphs.length ? Math.min(...glyphs.map((g) => g.confidence)) : 0);
const appleLength = (glyphs: Glyph[]): boolean => glyphs.length >= 10 && glyphs.length <= 12;

function preferred(closeUp: Glyph[], first: Glyph[], apple: boolean): Glyph[] {
  if (apple && appleLength(closeUp) !== appleLength(first)) return appleLength(closeUp) ? closeUp : first;
  return sureness(closeUp) >= sureness(first) ? closeUp : first;
}

async function withSettledSerial(reading: LabelReading, image: HTMLCanvasElement, page: PhotoText, reader: PhotoReader): Promise<LabelReading> {
  const serial = reading.fields.serial;
  if (!serial) return reading;
  const apple = reading.fields.brand === 'Apple';
  const word = page.words.find((w) => serialKey(w.text) === serialKey(serial));
  let settled = settleUnmeasured(serial, apple);
  if (word) {
    const cut = cutOut(straightened(image, page.rotation), word);
    const bitmap = greys(cut.ctx, cut.canvas.width, cut.canvas.height);
    const first = word.symbols.map(glyph).filter(isCode);
    const closeUp = (await reader.code(cut.canvas)).words.flatMap((w) => w.symbols)
      .map((symbol): Glyph => ({ ...glyph(symbol), shape: glyphShape(bitmap, cut.canvas.width, symbol) }))
      .filter(isCode);
    const others = page.words.filter((w) => w !== word).flatMap((w) => w.symbols.map(glyph));
    const same = closeUp.length === first.length;
    const merged = same
      ? closeUp.map((close, i) => { const before = first[i]; return before && before.text.toUpperCase() !== close.text.toUpperCase() && before.confidence > close.confidence ? { ...close, text: before.text, confidence: before.confidence } : close; })
      : preferred(closeUp, first, apple);
    settled = settleSerial(merged, others, apple);
    const settledChars = [...settled.serial];
    const differs = same ? first.flatMap((g, i) => (g.text.toUpperCase() === closeUp[i]?.text.toUpperCase() || settledChars[i] !== merged[i]?.text.toUpperCase() ? [] : [i + 1])) : [];
    if (!same) settled.doubts.push(t('a second reading of the serial number gave a different number of characters'));
    else if (differs.length) settled.doubts.push(t('two readings disagree on character {positions}', { positions: differs.map((n) => num(n)).join(isArabic() ? '، ' : ', ') }));
  }
  const doubt = doubtSentence(settled.doubts);
  return { ...reading, fields: { ...reading.fields, serial: settled.serial }, marks: doubt ? { ...reading.marks, serial: doubt } : reading.marks };
}

export async function readPhoto(file: Blob, kind: ItemKind, types: string[], progress: Progress): Promise<LabelReading> {
  let photo: ImageBitmap;
  try {
    photo = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('This file is not a photo the browser can open.');
  }
  try {
    return await withPhotoOcr(progress, async (reader) => {
      let best: { reading: LabelReading; rank: number; image: HTMLCanvasElement; page: PhotoText } | null = null;
      for (const degrees of TURNS) {
        if (degrees) progress(t('Reading the photo turned {degrees}°', { degrees }));
        const image = prepared(photo, degrees);
        const page = await reader.page(image);
        const reading = readLabel(page.text, kind, types);
        const rank = reading.score + page.confidence / 100;
        if (!best || rank > best.rank) best = { reading, rank, image, page };
        if (reading.score >= ENOUGH) break;
      }
      if (!best) throw new Error('The photo could not be read.');
      progress(t('Checking the serial number'));
      return withSettledSerial(best.reading, best.image, best.page, reader);
    });
  } finally {
    photo.close();
  }
}
