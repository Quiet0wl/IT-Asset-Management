import { AppError } from '@/lib/errors';
import { t } from '@/i18n/translate';
import { withOcr, type Progress } from './ocr';

export interface Extracted {
  text: string;
  method: 'text' | 'ocr' | 'docx';
}

export const INTAKE_ACCEPT = '.pdf,.docx,.png,.jpg,.jpeg,.webp';
export const INTAKE_MAX_BYTES = 15 * 1024 * 1024;
const MAX_PAGES = 6;
const MIN_TEXT_CHARS = 40;

export type FileKind = 'pdf' | 'docx' | 'image';

export function kindOf(file: File): FileKind {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (ext === 'pdf' || file.type === 'application/pdf') return 'pdf';
  if (ext === 'docx' || file.type.includes('wordprocessingml')) return 'docx';
  if (['png', 'jpg', 'jpeg', 'webp'].includes(ext) || file.type.startsWith('image/')) return 'image';
  throw new AppError('Only PDF, DOCX, PNG, JPG and WebP files can be read.');
}

async function docxText(file: File): Promise<string> {
  const { default: PizZip } = await import('pizzip');
  let xml: string | null = null;
  try {
    const zip = new PizZip(await file.arrayBuffer());
    const part = (pattern: RegExp) => zip.file(pattern).map((f) => f.asText()).join('\n');
    xml = zip.file('word/document.xml') ? [part(/^word\/header\d*\.xml$/), part(/^word\/document\.xml$/), part(/^word\/footer\d*\.xml$/)].join('\n') : null;
  } catch {
    throw new AppError('The file is not a valid .docx document.');
  }
  if (!xml) throw new AppError('The document has no readable content.');
  return xml
    .replace(/<w:tab\/>/g, '\t')
    .replace(/<w:tc>[\s\S]*?<\/w:tc>/g, (cell) => cell.replace(/<\/w:p>/g, ' '))
    .replace(/<\/w:tc>/g, '\t')
    .replace(/<\/w:tr>/g, '\n')
    .replace(/<\/w:p>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/[ \t]+\n/g, '\n');
}

interface Positioned { str: string; x: number; y: number; w: number }

function linesFromItems(items: Positioned[]): string {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: Positioned[][] = [];
  for (const it of sorted) {
    const line = lines[lines.length - 1];
    if (line && Math.abs((line[0]?.y ?? 0) - it.y) <= 4) line.push(it); else lines.push([it]);
  }
  return lines.map((line) => {
    const row = [...line].sort((a, b) => a.x - b.x);
    let out = '';
    let end = 0;
    for (const it of row) {
      if (out) out += it.x - end > 18 ? '\t' : ' ';
      out += it.str;
      end = it.x + it.w;
    }
    return out;
  }).join('\n');
}

export async function openPdf(file: File) {
  const pdfjs = await import('pdfjs-dist');
  const { default: workerUrl } = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  try {
    return { pdfjs, pdf: await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), wasmUrl: '/pdfjs/wasm/' }).promise };
  } catch (err) {
    const name = (err as { name?: string }).name;
    if (name === 'PasswordException') throw new AppError('The PDF is password protected. Remove the password and upload it again.');
    throw new AppError('The PDF could not be opened. It may be damaged.');
  }
}

async function pdfText(file: File, progress: Progress): Promise<Extracted> {
  const { pdf } = await openPdf(file);

  const pageCount = Math.min(pdf.numPages, MAX_PAGES);
  const pages: string[] = [];
  for (let n = 1; n <= pageCount; n++) {
    progress(t('Reading page {page} of {pages}', { page: n, pages: pageCount }));
    const page = await pdf.getPage(n);
    const content = await page.getTextContent();
    const items: Positioned[] = [];
    for (const item of content.items) {
      if (!('str' in item) || !item.str.trim()) continue;
      items.push({ str: item.str, x: item.transform[4] ?? 0, y: item.transform[5] ?? 0, w: item.width });
    }
    pages.push(linesFromItems(items));
  }
  const text = pages.join('\n\n');
  if (text.replace(/\s/g, '').length >= MIN_TEXT_CHARS) return { text, method: 'text' };

  const recognised = await withOcr(progress, async (recognise) => {
    const out: string[] = [];
    for (let n = 1; n <= pageCount; n++) {
      progress(t('Scanning page {page} of {pages}', { page: n, pages: pageCount }));
      const page = await pdf.getPage(n);
      const viewport = page.getViewport({ scale: 2 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      await page.render({ canvas, viewport }).promise;
      out.push(await recognise(canvas));
    }
    return out.join('\n\n');
  });
  return { text: recognised, method: 'ocr' };
}

export async function extractText(file: File, progress: Progress): Promise<Extracted> {
  const kind = kindOf(file);
  if (kind === 'docx') { progress(t('Reading the document')); return { text: await docxText(file), method: 'docx' }; }
  if (kind === 'image') {
    const text = await withOcr(progress, (recognise) => recognise(file));
    return { text, method: 'ocr' };
  }
  return pdfText(file, progress);
}
