import { DOCX_TYPE } from '@/lib/download';
import type { LegacyLayout } from './layout';
import { fillLine, type LegacyValues } from './legacy-values';

const xmlEscape = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const xmlUnescape = (text: string): string => text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const LINE_BREAK = '</w:t><w:br/><w:t xml:space="preserve">';

function fillRuns(xml: string, values: LegacyValues): string {
  return xml.replace(/<w:t(\s[^>]*)?>([^<]*\{\{[^<]*)<\/w:t>/g, (_all, _attrs, text: string) => (
    `<w:t xml:space="preserve">${fillLine(xmlUnescape(text), values).map(xmlEscape).join(LINE_BREAK)}</w:t>`));
}

const LINE = 290;
const CHAR = 5.8;
const CELL_PADDING = 11;
const MIN_TITLE = 760;
const MIN_SIGNATURE_BOX = 720;
const MIN_LABEL_ROW = 300;
const MARGIN = 1.2;
const LABEL_LINE = 250;
const LABEL_CHAR = 5.8;

const ROW = /<w:tr[ >][\s\S]*?<\/w:tr>/g;
const HEIGHT = /(<w:trHeight[^>]*w:val=")(\d+)(")/;
const PARAGRAPH = /<w:p(?:\s[^>]*)?>(?:(?!<w:p[ >])[\s\S])*?<\/w:p>|<w:p\/>/g;
const isBlank = (paragraph: string): boolean => !/<w:t[ >][^<]*\S|<w:drawing|<w:pict|<w:sectPr/.test(paragraph.replace(/<w:t[^>]*>\s*<\/w:t>/g, ''));

const heightOf = (row: string): number => Number(row.match(HEIGHT)?.[2] ?? 0);
const withHeight = (row: string, value: number): string => row.replace(HEIGHT, (_all, before: string, _old: string, after: string) => `${before}${Math.max(0, Math.round(value))}${after}`);

function linesIn(values: string[], width: number): number {
  const perLine = Math.max(8, Math.floor((width - CELL_PADDING) / CHAR));
  return values.reduce((n, value) => n + Math.max(1, Math.ceil(value.length / perLine)), 0);
}

function keepOnePage(xml: string, values: LegacyValues, layout: LegacyLayout): string {
  const rows = xml.match(ROW) ?? [];
  const find = (token: string) => rows.findIndex((r) => r.includes(token));
  const [narrow = 100, wide = 150] = [layout.columns[1], layout.columns[3]];
  const itemRow = find('{{SerialNumber}}');
  const brandRow = find('{{ModelNumber}}');
  const specRow = find('{{Specification}}');
  if (itemRow < 0 || brandRow < 0 || specRow < 0) return xml;

  const next = [...rows];
  const grow = (index: number, lines: number): number => Math.max(0, lines * LINE + 60 - Math.max(heightOf(next[index] ?? ''), LINE));
  const specParagraphs = (next[specRow] ?? '').match(PARAGRAPH) ?? [];
  const specLines = specParagraphs.length - 1 + linesIn(values.Specification, layout.columns.reduce((n, w) => n + w, 0));
  let needed = grow(itemRow, Math.max(values.SerialNumber.length, linesIn(values['Item Type'], narrow)))
    + grow(brandRow, Math.max(linesIn(values.ModelNumber, wide), linesIn(values.Brands, narrow)))
    + grow(specRow, specLines);
  if (needed <= 0) return xml;
  needed = needed * MARGIN + LINE;

  const lower = (index: number, floor: number) => {
    const row = next[index];
    if (!row || needed <= 0) return;
    const taken = Math.min(needed, Math.max(0, heightOf(row) - floor));
    next[index] = withHeight(row, heightOf(row) - taken);
    needed -= taken;
  };
  lower(specRow, specLines * LINE + 60);
  if (needed > 0) {
    const blanks = specParagraphs.filter(isBlank);
    next[specRow] = (next[specRow] ?? '').replace(PARAGRAPH, (paragraph) => (isBlank(paragraph) ? '' : paragraph));
    needed -= blanks.length * LINE;
    lower(specRow, (specLines - blanks.length) * LINE + 60);
  }
  const tableWidth = layout.columns.reduce((n, w) => n + w, 0);
  const undertaking = (next[specRow + 2] ?? '').replace(/<[^>]+>/g, '').trim();
  const textHeight = Math.ceil(undertaking.length / Math.floor((tableWidth - CELL_PADDING) / LABEL_CHAR)) * LABEL_LINE + 100;
  next[specRow + 1] = (next[specRow + 1] ?? '').replace(/[\u00a0 ]{3,}(<\/w:t>)/g, '$1');
  lower(specRow + 1, MIN_LABEL_ROW);
  lower(specRow + 3, Math.max(0, textHeight - heightOf(next[specRow + 2] ?? '')));
  lower(0, MIN_TITLE);
  lower(rows.length - 1, MIN_SIGNATURE_BOX);

  let i = 0;
  return xml.replace(ROW, () => next[i++] ?? '');
}

function collapseTail(xml: string): string {
  const end = xml.lastIndexOf('</w:tbl>');
  if (end < 0) return xml;
  const tail = xml.slice(end + 8).replace(PARAGRAPH, (paragraph) => (
    isBlank(paragraph) ? '<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/><w:rPr><w:sz w:val="2"/></w:rPr></w:pPr></w:p>' : paragraph));
  return xml.slice(0, end + 8) + tail;
}

export async function fillLegacyDocx(template: Uint8Array, values: LegacyValues, layout: LegacyLayout): Promise<Blob> {
  const { default: PizZip } = await import('pizzip');
  const zip = new PizZip(template);
  const part = zip.file('word/document.xml');
  if (!part) throw new Error('The old-form template is not a valid Word document.');
  zip.file('word/document.xml', fillRuns(collapseTail(keepOnePage(part.asText(), values, layout)), values));
  return zip.generate({ type: 'blob', mimeType: DOCX_TYPE, compression: 'DEFLATE' });
}
