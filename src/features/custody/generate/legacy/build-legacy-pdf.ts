import { PDFDocument, rgb, type PDFPage } from 'pdf-lib';
import type { FontFiles } from '../fonts';
import { PdfFontProgram } from '../pdf/embed-font';
import { TextEngine, hex, para, type Fonts, type Para, type Style } from '../pdf/text';
import type { LegacyCell, LegacyLayout, LegacyRow } from './layout';
import { fillLine, type LegacyValues } from './legacy-values';

const INK = rgb(0, 0, 0);
const BORDER = 0.5;
const PAD_X = 5.4;
const PAD_Y = 2;
const TITLE_AIR = 12;
const MIN_SIGNATURE_BOX = 40;

interface PlacedCell {
  cell: LegacyCell;
  x: number;
  width: number;
  lines: string[];
}

interface PlacedRow {
  cells: PlacedCell[];
  minimum: number;
  height: number;
}

class LegacySheet {
  private readonly engine: TextEngine;

  constructor(fonts: Fonts, private readonly layout: LegacyLayout, private readonly values: LegacyValues) {
    this.engine = new TextEngine(fonts);
  }

  private paras(placed: PlacedCell): Para[] {
    const style: Style = { face: 'sans', size: placed.cell.size, color: INK };
    return placed.lines.map((text) => para(text, style, placed.cell.align));
  }

  private contentHeight(placed: PlacedCell): number {
    return this.paras(placed).reduce((n, p) => n + this.engine.height(p, placed.width - 2 * PAD_X), 0);
  }

  private needed(row: PlacedRow): number {
    return Math.max(0, ...row.cells.map((c) => this.contentHeight(c))) + 2 * PAD_Y;
  }

  private place(row: LegacyRow): PlacedRow {
    let column = 0;
    const cells = row.cells.map((cell): PlacedCell => {
      const x = this.layout.x + this.layout.columns.slice(0, column).reduce((n, w) => n + w, 0);
      const width = this.layout.columns.slice(column, column + cell.span).reduce((n, w) => n + w, 0);
      column += cell.span;
      return { cell, x, width, lines: cell.lines.flatMap((line) => fillLine(line, this.values)) };
    });
    const placed: PlacedRow = { cells, minimum: row.height, height: 0 };
    placed.height = Math.max(row.height, this.needed(placed));
    return placed;
  }

  private fit(rows: PlacedRow[]): void {
    const over = () => this.layout.top + rows.reduce((n, r) => n + r.height, 0) - this.layout.bottomLimit;
    const give = (row: PlacedRow, floor: number) => { row.height -= Math.min(Math.max(0, over()), Math.max(0, row.height - floor)); };
    const last = rows.length - 1;
    const isBox = (row: PlacedRow, i: number) => i > 0 && i < last && row.cells.length === 1 && !row.cells[0]?.cell.fill && row.cells[0]?.lines.some(Boolean);
    const squeeze = () => {
      rows.forEach((row, i) => { if (isBox(row, i)) give(row, this.needed(row)); });
      const title = rows[0];
      if (title) give(title, this.needed(title) + TITLE_AIR);
      const signatures = rows[last];
      if (signatures) give(signatures, Math.max(this.needed(signatures), MIN_SIGNATURE_BOX));
    };
    squeeze();
    if (over() <= 0) return;
    rows.forEach((row, i) => { if (isBox(row, i)) for (const c of row.cells) c.lines = c.lines.filter(Boolean); });
    squeeze();
  }

  draw(page: PDFPage): void {
    const pageHeight = this.layout.page[1];
    const rows = this.layout.rows.map((row) => this.place(row));
    this.fit(rows);
    const tableWidth = this.layout.columns.reduce((n, w) => n + w, 0);
    const line = (x1: number, y1: number, x2: number, y2: number) => page.drawLine({ start: { x: x1, y: pageHeight - y1 }, end: { x: x2, y: pageHeight - y2 }, thickness: BORDER, color: INK });

    let top = this.layout.top;
    rows.forEach((row, index) => {
      const previous = rows[index - 1];
      for (const placed of row.cells) {
        const { cell, x, width } = placed;
        if (cell.fill) page.drawRectangle({ x, y: pageHeight - top - row.height, width, height: row.height, color: hex(cell.fill) });
        let y = top + (cell.vAlign === 'center' ? (row.height - this.contentHeight(placed)) / 2 : PAD_Y);
        for (const p of this.paras(placed)) y += this.engine.draw(page, p, x + PAD_X, pageHeight - y, width - 2 * PAD_X);
        line(x, top, x, top + row.height);
      }
      line(this.layout.x + tableWidth, top, this.layout.x + tableWidth, top + row.height);
      const hidden = previous && previous.cells.every((c) => c.cell.noBottom) && row.cells.every((c) => c.cell.noTop);
      if (!hidden) line(this.layout.x, top, this.layout.x + tableWidth, top);
      top += row.height;
    });
    line(this.layout.x, top, this.layout.x + tableWidth, top);
  }
}

export async function buildLegacyPdf(values: LegacyValues, layout: LegacyLayout, background: Uint8Array, fontFiles: FontFiles, title: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const fonts: Fonts = {
    sans: new PdfFontProgram(doc, fontFiles.sans),
    sansBold: new PdfFontProgram(doc, fontFiles.sansBold),
    mono: new PdfFontProgram(doc, fontFiles.mono),
    arabic: new PdfFontProgram(doc, fontFiles.arabic),
    arabicBold: new PdfFontProgram(doc, fontFiles.arabicBold),
  };
  const [backdrop] = await doc.embedPdf(background, [0]);
  const page = doc.addPage(layout.page);
  if (backdrop) page.drawPage(backdrop, { x: 0, y: 0, width: layout.page[0], height: layout.page[1] });
  doc.setTitle(title);
  doc.setCreator('Nukhbawi IT');
  doc.setProducer('Nukhbawi IT');
  doc.setCreationDate(new Date());
  new LegacySheet(fonts, layout, values).draw(page);
  for (const font of Object.values(fonts)) font.finish();
  return doc.save();
}
