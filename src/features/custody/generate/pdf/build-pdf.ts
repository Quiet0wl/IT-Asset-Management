import { PDFDocument, rgb, type PDFImage, type PDFPage, type RGB } from 'pdf-lib';
import { printShade, tint } from '@/lib/color';
import type { DocumentData, DocumentItem } from '../document-data';
import type { Branding } from '../branding';
import { DOCUMENT_CONTENT, type DocumentContent } from '../content';
import { PdfFontProgram } from './embed-font';
import type { FontFiles } from '../fonts';
import { TextEngine, hex, para, type Align, type Fonts, type Para, type Style } from './text';

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN = { top: 45, right: 51, bottom: 52, left: 51 };
const WIDTH = PAGE_W - MARGIN.left - MARGIN.right;
const GAP = 8;
const PAD_X = 5.5;
const BORDER = 0.5;
const LOGO_BOX = { w: 120, h: 50 };
const HEADER_LEFT = 240;
const HEADER_CLEARANCE = 8;
const UNDERTAKING_PAD = { x: 10, y: 8 };
const BAR = 3;
const FOOTER_BOTTOM = 18;
const UNDERTAKING_TINT = 0.056;

const INK = hex('#1A1A1A');
const GREY = hex('#6E6E6E');
const BODY = hex('#333333');
const LINE = hex('#C4C4C4');
const WHITE = rgb(1, 1, 1);

interface Cell {
  paras: Para[];
  padY: number;
  padX?: number;
  fill?: RGB;
  vAlign: 'top' | 'center' | 'bottom';
}

const ITEM_COLUMNS = [30, 67.5, 57.5, 105, 125, 60, WIDTH - 445];
const ITEM_ALIGN: Align[] = ['center', 'left', 'left', 'left', 'left', 'center', 'center'];
const TWO = [WIDTH / 2, WIDTH / 2];
const THREE = [164.4, 164.4, WIDTH - 328.8];

class Sheet {
  private page!: PDFPage;
  private readonly pages: PDFPage[] = [];
  private y = 0;
  private readonly engine: TextEngine;
  private readonly accent: RGB;
  private readonly content: DocumentContent;
  private readonly styles: Record<'labelAr' | 'labelEn' | 'bannerAr' | 'bannerEn' | 'value' | 'cell' | 'mono' | 'undertakingAr' | 'undertakingEn' | 'sigAr' | 'sigEn' | 'sigLine' | 'footer' | 'titleAr' | 'titleEn' | 'formNo' | 'name', Style>;

  constructor(
    private readonly doc: PDFDocument,
    fonts: Fonts,
    private readonly data: DocumentData,
    private readonly branding: Branding,
    private readonly logo: PDFImage | null,
  ) {
    this.engine = new TextEngine(fonts);
    this.content = DOCUMENT_CONTENT[data.kind];
    this.accent = hex(printShade(branding.accent));
    const a = this.accent;
    this.styles = {
      labelAr: { face: 'sansBold', size: 7, color: WHITE },
      labelEn: { face: 'sansBold', size: 6.5, color: WHITE, spacing: 0.5 },
      bannerAr: { face: 'sansBold', size: 9, color: WHITE },
      bannerEn: { face: 'sansBold', size: 8, color: WHITE, spacing: 1 },
      value: { face: 'sans', size: 9, color: INK },
      cell: { face: 'sans', size: 8.5, color: INK },
      mono: { face: 'mono', size: 8.5, color: INK },
      undertakingAr: { face: 'sans', size: 8.5, color: INK },
      undertakingEn: { face: 'sans', size: 7.5, color: BODY },
      sigAr: { face: 'sansBold', size: 7, color: GREY },
      sigEn: { face: 'sansBold', size: 6.5, color: GREY, spacing: 0.5 },
      sigLine: { face: 'sans', size: 7, color: GREY },
      footer: { face: 'sans', size: 6.5, color: GREY },
      titleAr: { face: 'sansBold', size: 15, color: a },
      titleEn: { face: 'sansBold', size: 10, color: INK, spacing: 1.5 },
      formNo: { face: 'sans', size: 7, color: GREY },
      name: { face: 'sansBold', size: 12, color: a },
    };
  }

  build(): void {
    this.newPage();
    this.companyAndDate();
    this.employee();
    this.assets();
    this.closing();
    this.pages.forEach((page, i) => this.footer(page, i + 1, this.pages.length));
  }

  private newPage(): void {
    this.page = this.doc.addPage([PAGE_W, PAGE_H]);
    this.pages.push(this.page);
    this.y = PAGE_H - MARGIN.top;
    this.header();
  }

  private ensure(height: number): void {
    if (this.y - height < MARGIN.bottom) this.newPage();
  }

  private footer(page: PDFPage, number: number, total: number): void {
    const lines = [this.data.CompanyLegalName.trim(), `Page ${number} of ${total}`].filter(Boolean).map((t) => para(t, this.styles.footer, 'center'));
    let top = FOOTER_BOTTOM + lines.reduce((n, p) => n + this.engine.height(p, WIDTH), 0);
    for (const p of lines) top -= this.engine.draw(page, p, MARGIN.left, top, WIDTH);
  }

  private label(ar: string, en: string): Cell {
    return { paras: [para(ar, this.styles.labelAr, 'center'), para(en, this.styles.labelEn, 'center')], padY: 2.5, fill: this.accent, vAlign: 'center' };
  }

  private value(text: string, style = this.styles.value, align: Align = 'center'): Cell {
    return { paras: [para(text, style, align)], padY: 4.5, vAlign: 'center' };
  }

  private cellHeight(cell: Cell, width: number): number {
    const padX = cell.padX ?? PAD_X;
    return cell.padY * 2 + cell.paras.reduce((n, p) => n + this.engine.height(p, width - 2 * padX), 0);
  }

  private rowHeight(cells: Cell[], widths: number[], minHeight: number): number {
    return Math.max(minHeight, ...cells.map((c, i) => this.cellHeight(c, widths[i] ?? 0)));
  }

  private row(cells: Cell[], widths: number[], minHeight: number, bordered: boolean): number {
    const height = this.rowHeight(cells, widths, minHeight);
    let x = MARGIN.left;
    cells.forEach((cell, i) => {
      const width = widths[i] ?? 0;
      if (cell.fill) this.page.drawRectangle({ x, y: this.y - height, width, height, color: cell.fill });
      if (bordered) this.page.drawRectangle({ x, y: this.y - height, width, height, borderColor: LINE, borderWidth: BORDER });
      const content = this.cellHeight(cell, width);
      const free = height - content;
      let top = this.y - cell.padY - (cell.vAlign === 'center' ? free / 2 : cell.vAlign === 'bottom' ? free : 0);
      const padX = cell.padX ?? PAD_X;
      for (const p of cell.paras) top -= this.engine.draw(this.page, p, x + padX, top, width - 2 * padX);
      x += width;
    });
    this.y -= height;
    return height;
  }

  private bannerCell(ar: string, en: string): Cell {
    return { paras: [para(ar, this.styles.bannerAr, 'center'), para(en, this.styles.bannerEn, 'center')], padY: 2.5, fill: this.accent, vAlign: 'center' };
  }

  private banner(ar: string, en: string): void {
    this.row([this.bannerCell(ar, en)], [WIDTH], 0, false);
  }

  private bannerHeight(ar: string, en: string): number {
    return this.rowHeight([this.bannerCell(ar, en)], [WIDTH], 0);
  }

  private header(): void {
    const s = this.styles;
    const rightWidth = WIDTH - HEADER_LEFT - 2 * PAD_X;
    const right = [
      para(this.content.title.ar, s.titleAr, 'right'),
      para(this.content.title.en, s.titleEn, 'right', { before: 2 }),
      para(`Form No. ${this.data.FormNumber}`, s.formNo, 'right', { before: 3 }),
    ];
    const rightHeight = right.reduce((n, p) => n + this.engine.height(p, rightWidth), 0);

    const x0 = MARGIN.left + PAD_X;
    let logoWidth = 0;
    let logoHeight = 0;
    if (this.logo) {
      const scale = Math.min(LOGO_BOX.w / this.logo.width, LOGO_BOX.h / this.logo.height);
      logoWidth = this.logo.width * scale;
      logoHeight = this.logo.height * scale;
    }
    const name = this.logo ? null : para(this.branding.companyName, s.name, 'left');
    const nameX = x0 + logoWidth + (logoWidth ? GAP : 0);
    const nameWidth = MARGIN.left + HEADER_LEFT - nameX;
    const nameHeight = name ? this.engine.height(name, nameWidth) : 0;

    const height = Math.max(LOGO_BOX.h, rightHeight, logoHeight, nameHeight);
    const bottom = this.y - height;
    const centred = (h: number) => bottom + (height - h) / 2;
    if (this.logo) this.page.drawImage(this.logo, { x: x0, y: centred(logoHeight), width: logoWidth, height: logoHeight });
    if (name) this.engine.draw(this.page, name, nameX, centred(nameHeight) + nameHeight, nameWidth);

    let top = centred(rightHeight) + rightHeight;
    for (const p of right) top -= this.engine.draw(this.page, p, MARGIN.left + HEADER_LEFT + PAD_X, top, rightWidth);

    const rule = bottom - HEADER_CLEARANCE;
    this.page.drawRectangle({ x: MARGIN.left, y: rule - 1.5, width: WIDTH, height: 1.5, color: this.accent });
    this.y = rule - 1.5 - GAP;
  }

  private companyAndDate(): void {
    this.ensure(50);
    this.row([this.label('الشركة', 'COMPANY'), this.label('التاريخ', 'DATE')], TWO, 0, true);
    this.row([this.value(this.data.Company), this.value(this.data.Date)], TWO, 23, true);
    this.y -= GAP;
  }

  private employee(): void {
    const d = this.data;
    const rows: Array<[Cell[], number]> = [
      [[this.label('الاسم', 'NAME'), this.label('الرقم الوظيفي', 'EMPLOYEE NO.'), this.label('رقم الهوية', 'ID NUMBER')], 0],
      [[this.value(d.Name), this.value(d.EmployeeNumber), this.value(d.ID)], 23],
      [[this.label('المسمى الوظيفي', 'DESIGNATION'), this.label('الإدارة', 'DEPARTMENT'), this.label('رقم الجوال', 'PHONE NUMBER')], 0],
      [[this.value(d.Designation), this.value(d.Department), this.value(d.ContactNumber)], 23],
    ];
    const { ar, en } = this.content.employeeBanner;
    const height = this.bannerHeight(ar, en) + rows.reduce((n, [cells, min]) => n + this.rowHeight(cells, THREE, min), 0);
    this.ensure(height);
    this.banner(ar, en);
    for (const [cells, min] of rows) this.row(cells, THREE, min, true);
    this.y -= GAP;
  }

  private itemCells(item: DocumentItem): Cell[] {
    const s = this.styles;
    const texts = [String(item.index), item.type, item.brand, item.spec, item.serial, item.condition, String(item.qty)];
    return texts.map((text, i) => ({
      paras: [para(text, i === 4 ? s.mono : s.cell, ITEM_ALIGN[i])],
      padY: 3.5,
      vAlign: 'center' as const,
    }));
  }

  private assets(): void {
    const header = [
      this.label('م', '#'), this.label('نوع الجهاز', 'ITEM TYPE'), this.label('العلامة التجارية', 'BRAND'), this.label('الموديل / المواصفات', 'MODEL / SPECIFICATION'),
      this.label('الرقم التسلسلي', 'SERIAL NUMBER'), this.label('الحالة', 'CONDITION'), this.label('الكمية', 'QTY'),
    ];
    const headerHeight = this.rowHeight(header, ITEM_COLUMNS, 0);
    const first = this.data.items[0];
    const { ar, en } = this.content.assetsBanner;
    this.ensure(this.bannerHeight(ar, en) + headerHeight + (first ? this.rowHeight(this.itemCells(first), ITEM_COLUMNS, 22) : 0));
    this.banner(ar, en);
    this.row(header, ITEM_COLUMNS, 0, true);
    for (const item of this.data.items) {
      const cells = this.itemCells(item);
      if (this.y - this.rowHeight(cells, ITEM_COLUMNS, 22) < MARGIN.bottom) {
        this.newPage();
        this.row(header, ITEM_COLUMNS, 0, true);
      }
      this.row(cells, ITEM_COLUMNS, 22, true);
    }
    this.y -= GAP;
  }

  private undertakingCell(): Cell {
    return {
      paras: [
        { runs: [{ text: this.content.undertaking.ar, style: this.styles.undertakingAr }], align: 'justify', dir: 'rtl', after: 6 },
        { runs: [{ text: this.content.undertaking.en, style: this.styles.undertakingEn }], align: 'justify', dir: 'ltr' },
      ],
      padY: UNDERTAKING_PAD.y,
      padX: UNDERTAKING_PAD.x,
      fill: hex(tint(printShade(this.branding.accent), UNDERTAKING_TINT)),
      vAlign: 'top',
    };
  }

  private signatureCells(): Cell[] {
    const s = this.styles;
    const block = (ar: string, en: string): Cell => ({
      paras: [
        { runs: [{ text: ar, style: s.sigAr }, { text: en, style: s.sigEn, gap: 8 }], align: 'left', dir: 'ltr' },
        { runs: [{ text: 'Signature /', style: s.sigLine }, { text: 'التوقيع:', style: s.sigLine }], align: 'left', dir: 'ltr', before: 35, after: 8 },
      ],
      padY: 6,
      vAlign: 'top',
    });
    return this.content.signatures.map((sig) => block(sig.ar, sig.en));
  }

  private closing(): void {
    const undertaking = this.undertakingCell();
    const signatures = this.signatureCells();
    const boxHeight = this.rowHeight([undertaking], [WIDTH], 0);
    const { undertakingBanner: u, signaturesBanner: sg } = this.content;
    this.ensure(this.bannerHeight(u.ar, u.en) + boxHeight + GAP + this.bannerHeight(sg.ar, sg.en) + this.rowHeight(signatures, TWO, 0));
    this.banner(u.ar, u.en);
    this.row([undertaking], [WIDTH], 0, false);
    this.page.drawRectangle({ x: MARGIN.left, y: this.y, width: BAR, height: boxHeight, color: this.accent });
    this.page.drawRectangle({ x: MARGIN.left + WIDTH - BAR, y: this.y, width: BAR, height: boxHeight, color: this.accent });
    this.y -= GAP;
    this.banner(sg.ar, sg.en);
    this.row(signatures, TWO, 0, true);
  }
}

export async function buildDocumentPdf(data: DocumentData, branding: Branding, fontFiles: FontFiles): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const fonts: Fonts = {
    sans: new PdfFontProgram(doc, fontFiles.sans),
    sansBold: new PdfFontProgram(doc, fontFiles.sansBold),
    mono: new PdfFontProgram(doc, fontFiles.mono),
    arabic: new PdfFontProgram(doc, fontFiles.arabic),
    arabicBold: new PdfFontProgram(doc, fontFiles.arabicBold),
  };
  const logo = branding.logo ? (branding.logo.type === 'png' ? await doc.embedPng(branding.logo.bytes) : await doc.embedJpg(branding.logo.bytes)) : null;
  const content = DOCUMENT_CONTENT[data.kind];
  doc.setTitle(`${data.FormNumber} ${content.name}`);
  doc.setSubject(`${content.name} for ${data.Name}, ${data.Company}`);
  doc.setCreator('Nukhbawi IT');
  doc.setProducer('Nukhbawi IT');
  doc.setCreationDate(new Date());
  new Sheet(doc, fonts, data, branding, logo).build();
  for (const font of Object.values(fonts)) font.finish();
  return doc.save();
}
