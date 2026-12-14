import type { DocumentKind } from '@/data/types';
import { AppError } from '@/lib/errors';
import { t } from '@/i18n/translate';
import { kindOf, openPdf } from '../intake/extract-text';
import { ocrWords, type Progress } from '../intake/ocr';
import { docxHasSignature } from './docx';
import { hasInk, type Bitmap } from './ink';
import { employeeBox, type PageWord } from './locate';

export type SignatureCheck = 'found' | 'missing';

const MAX_PAGES = 3;
const PDF_SCALE = 2;
const IMAGE_WIDTH = 1800;
const MIN_TEXT_WORDS = 12;
const CLOSE_UP = { from: 0.5, scale: 1.5 };

function bitmapOf(canvas: HTMLCanvasElement): Bitmap {
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new AppError('The page could not be read.');
  return context.getImageData(0, 0, canvas.width, canvas.height);
}

function judge(bitmap: Bitmap, words: PageWord[], kind: DocumentKind): SignatureCheck | null {
  const found = employeeBox(bitmap, words, kind);
  return found ? (hasInk(bitmap, found.box, found.printed) ? 'found' : 'missing') : null;
}

async function closeUpWords(canvas: HTMLCanvasElement, progress: Progress): Promise<PageWord[]> {
  const top = Math.round(canvas.height * CLOSE_UP.from);
  const part = document.createElement('canvas');
  part.width = Math.round(canvas.width * CLOSE_UP.scale);
  part.height = Math.round((canvas.height - top) * CLOSE_UP.scale);
  const context = part.getContext('2d');
  if (!context) throw new AppError('The page could not be read.');
  context.imageSmoothingQuality = 'high';
  context.drawImage(canvas, 0, top, canvas.width, canvas.height - top, 0, 0, part.width, part.height);
  return (await ocrWords(part, progress)).map((w) => ({
    text: w.text, x0: w.x0 / CLOSE_UP.scale, x1: w.x1 / CLOSE_UP.scale, y0: top + w.y0 / CLOSE_UP.scale, y1: top + w.y1 / CLOSE_UP.scale,
  }));
}

async function judgeScan(canvas: HTMLCanvasElement, kind: DocumentKind, progress: Progress): Promise<SignatureCheck | null> {
  const bitmap = bitmapOf(canvas);
  return judge(bitmap, await ocrWords(canvas, progress), kind) ?? judge(bitmap, await closeUpWords(canvas, progress), kind);
}

async function checkPdf(file: File, kind: DocumentKind, progress: Progress): Promise<SignatureCheck> {
  const { pdfjs, pdf } = await openPdf(file);
  for (let n = pdf.numPages; n >= Math.max(1, pdf.numPages - MAX_PAGES + 1); n--) {
    progress(t('Looking for the signature on page {page}', { page: n }));
    const page = await pdf.getPage(n);
    const viewport = page.getViewport({ scale: PDF_SCALE });
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    await page.render({ canvas, viewport }).promise;

    const words: PageWord[] = [];
    for (const item of (await page.getTextContent()).items) {
      if (!('str' in item) || !item.str.trim()) continue;
      const matrix = pdfjs.Util.transform(viewport.transform, item.transform) as number[];
      const height = Math.hypot(matrix[2] ?? 0, matrix[3] ?? 0);
      const x0 = matrix[4] ?? 0;
      const y1 = matrix[5] ?? 0;
      const width = item.width * viewport.scale;
      for (const match of item.str.matchAll(/\S+/g)) {
        const from = (match.index ?? 0) / item.str.length;
        const to = ((match.index ?? 0) + match[0].length) / item.str.length;
        words.push({ text: match[0], x0: x0 + width * from, x1: x0 + width * to, y0: y1 - height, y1 });
      }
    }
    const answer = (words.length >= MIN_TEXT_WORDS ? judge(bitmapOf(canvas), words, kind) : null) ?? await judgeScan(canvas, kind, progress);
    if (answer) return answer;
  }
  return 'missing';
}

async function checkImage(file: File, kind: DocumentKind, progress: Progress): Promise<SignatureCheck> {
  let image: ImageBitmap;
  try {
    image = await createImageBitmap(file);
  } catch {
    throw new AppError('The image could not be opened. It may be damaged.');
  }
  const scale = Math.min(1, IMAGE_WIDTH / image.width);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new AppError('The image could not be read.');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return (await judgeScan(canvas, kind, progress)) ?? 'missing';
}

async function checkDocx(file: File, kind: DocumentKind): Promise<SignatureCheck> {
  const { default: PizZip } = await import('pizzip');
  let xml: string | undefined;
  try {
    xml = new PizZip(await file.arrayBuffer()).file('word/document.xml')?.asText();
  } catch {
    throw new AppError('The file is not a valid .docx document.');
  }
  if (!xml) throw new AppError('The document has no readable content.');
  return docxHasSignature(xml, kind) ? 'found' : 'missing';
}

export async function checkSignature(file: File, kind: DocumentKind, progress: Progress): Promise<SignatureCheck> {
  const type = kindOf(file);
  if (type === 'docx') return checkDocx(file, kind);
  return type === 'image' ? checkImage(file, kind, progress) : checkPdf(file, kind, progress);
}
