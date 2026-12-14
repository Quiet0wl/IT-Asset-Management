import {
  AlignmentType, BorderStyle, CharacterSet, Document, Footer, Header, HeightRule, ImageRun, LineRuleType, Packer, PageNumber, Paragraph,
  ShadingType, Table, TableCell, TableLayoutType, TableRow, TextRun, VerticalAlign, WidthType,
  type IBorderOptions, type ITableBordersOptions, type ITableCellOptions,
} from 'docx';
import { printShade, tint } from '@/lib/color';
import type { DocumentData } from '../document-data';
import { DOCUMENT_CONTENT, type DocumentContent } from '../content';
import type { Branding } from '../branding';
import type { FontFiles } from '../fonts';
import { hasArabic, paragraphIsRtl } from '../pdf/bidi';
import { imageSize } from './image-size';

const FONT = { sans: 'IBM Plex Sans', arabic: 'IBM Plex Sans Arabic', mono: 'IBM Plex Mono' };
const SANS = { ascii: FONT.sans, hAnsi: FONT.sans, eastAsia: FONT.sans, cs: FONT.arabic };
const MONO = { ascii: FONT.mono, hAnsi: FONT.mono, eastAsia: FONT.mono, cs: FONT.mono };

const PAGE = { width: 11906, height: 16838 };
const MARGIN = { top: 900, right: 1020, bottom: 1040, left: 1020, header: 900, footer: 360 };
const WIDTH = 9866;
const GAP = 160;
const LOGO_BOX = { width: 120, height: 50 };
const HEADER_CLEARANCE = 160;
const UNDERTAKING_PAD = { x: 200, y: 160 };
const PX_PER_PT = 96 / 72;
const UNDERTAKING_TINT = 0.056;

const INK = '1A1A1A';
const GREY = '6E6E6E';
const BODY = '333333';
const LINE = 'C4C4C4';
const WHITE = 'FFFFFF';

interface Style {
  size: number;
  color: string;
  bold?: boolean;
  spacing?: number;
  mono?: boolean;
}

type Align = (typeof AlignmentType)[keyof typeof AlignmentType];

interface RowOptions {
  minHeight?: number;
  header?: boolean;
  vertical?: number;
  keepNext?: boolean;
}

const noBorder: IBorderOptions = { style: BorderStyle.NONE, size: 0, color: WHITE };
const lineBorder: IBorderOptions = { style: BorderStyle.SINGLE, size: 4, color: LINE };
const sides = (border: IBorderOptions): ITableBordersOptions => ({ top: border, bottom: border, left: border, right: border, insideHorizontal: border, insideVertical: border });
const margins = (vertical: number) => ({ top: vertical, bottom: vertical, left: 110, right: 110 });

function run(text: string, style: Style, rtl = hasArabic(text)): TextRun {
  return new TextRun({
    text,
    font: style.mono ? MONO : SANS,
    size: style.size * 2,
    sizeComplexScript: true,
    bold: style.bold,
    boldComplexScript: style.bold,
    color: style.color,
    characterSpacing: style.spacing ? style.spacing * 20 : undefined,
    rightToLeft: rtl,
  });
}

function para(children: (TextRun | ImageRun)[] | TextRun, align: Align, options: { rtl?: boolean; before?: number; after?: number; keepNext?: boolean; indent?: number } = {}): Paragraph {
  return new Paragraph({
    children: Array.isArray(children) ? children : [children],
    alignment: align,
    bidirectional: options.rtl,
    indent: options.indent === undefined ? undefined : { left: options.indent, right: options.indent },
    keepNext: options.keepNext,
    keepLines: options.keepNext,
    spacing: { before: options.before ?? 0, after: options.after ?? 0 },
  });
}

function text(value: string, style: Style, align: Align, keepNext = false): Paragraph {
  const rtl = paragraphIsRtl(value, 'auto');
  return para(run(value, style), rtl && align === AlignmentType.LEFT ? AlignmentType.RIGHT : align, { rtl, keepNext });
}

const gap = (after = GAP - 20, keepNext = false): Paragraph => new Paragraph({ children: [], keepNext, spacing: { before: 0, after, line: 20, lineRule: LineRuleType.EXACT } });
const glue = (keepNext = false): Paragraph => new Paragraph({ children: [], keepNext, spacing: { before: 0, after: 0, line: 1, lineRule: LineRuleType.EXACT } });

class Sheet {
  private readonly accent: string;
  private readonly content: DocumentContent;
  private readonly styles: Record<'labelAr' | 'labelEn' | 'bannerAr' | 'bannerEn' | 'value' | 'cell' | 'mono' | 'undertakingAr' | 'undertakingEn' | 'sigAr' | 'sigEn' | 'sigLine' | 'footer' | 'titleAr' | 'titleEn' | 'formNo' | 'name', Style>;

  constructor(private readonly data: DocumentData, private readonly branding: Branding) {
    this.accent = printShade(branding.accent).slice(1);
    this.content = DOCUMENT_CONTENT[data.kind];
    const a = this.accent;
    this.styles = {
      labelAr: { size: 7, bold: true, color: WHITE },
      labelEn: { size: 6.5, bold: true, color: WHITE, spacing: 0.5 },
      bannerAr: { size: 9, bold: true, color: WHITE },
      bannerEn: { size: 8, bold: true, color: WHITE, spacing: 1 },
      value: { size: 9, color: INK },
      cell: { size: 8.5, color: INK },
      mono: { size: 8.5, color: INK, mono: true },
      undertakingAr: { size: 8.5, color: INK },
      undertakingEn: { size: 7.5, color: BODY },
      sigAr: { size: 7, bold: true, color: GREY },
      sigEn: { size: 6.5, bold: true, color: GREY, spacing: 0.5 },
      sigLine: { size: 7, color: GREY },
      footer: { size: 6.5, color: GREY },
      titleAr: { size: 15, bold: true, color: a },
      titleEn: { size: 10, bold: true, color: INK, spacing: 1.5 },
      formNo: { size: 7, color: GREY },
      name: { size: 12, bold: true, color: a },
    };
  }

  private cell(children: Paragraph[], width: number, options: Partial<ITableCellOptions> & { fill?: string; vertical?: number } = {}): TableCell {
    const { fill, vertical = 50, ...rest } = options;
    return new TableCell({
      children,
      width: { size: width, type: WidthType.DXA },
      margins: margins(vertical),
      verticalAlign: VerticalAlign.CENTER,
      shading: fill ? { fill, type: ShadingType.CLEAR, color: 'auto' } : undefined,
      ...rest,
    });
  }

  private label(ar: string, en: string, width: number, keepNext = false): TableCell {
    return this.cell([para(run(ar, this.styles.labelAr, true), AlignmentType.CENTER, { rtl: true, keepNext }), para(run(en, this.styles.labelEn), AlignmentType.CENTER, { keepNext })], width, { fill: this.accent });
  }

  private value(value: string, width: number, align: Align = AlignmentType.CENTER, style = this.styles.value, vertical = 90): TableCell {
    return this.cell([text(value, style, align)], width, { vertical });
  }

  private table(rows: TableRow[], widths: number[], borders: ITableBordersOptions): Table {
    return new Table({ rows, columnWidths: widths, width: { size: WIDTH, type: WidthType.DXA }, layout: TableLayoutType.FIXED, borders });
  }

  private row(cells: TableCell[], options: RowOptions = {}): TableRow {
    const inner = (options.minHeight ?? 0) - 2 * (options.vertical ?? 90);
    return new TableRow({
      children: cells,
      tableHeader: options.header,
      cantSplit: true,
      keepNext: options.keepNext,
      height: inner > 0 ? { value: inner, rule: HeightRule.ATLEAST } : undefined,
    });
  }

  private banner(ar: string, en: string, keepNext = false): Table {
    const cell = this.cell([para(run(ar, this.styles.bannerAr, true), AlignmentType.CENTER, { rtl: true, keepNext }), para(run(en, this.styles.bannerEn), AlignmentType.CENTER, { keepNext })], WIDTH, { fill: this.accent });
    return this.table([this.row([cell], { keepNext })], [WIDTH], sides(noBorder));
  }

  private header(): Table {
    const s = this.styles;
    const left: (ImageRun | TextRun)[] = [];
    if (this.branding.logo) {
      const { bytes, type } = this.branding.logo;
      const size = imageSize(bytes, type);
      const scale = Math.min(LOGO_BOX.width / size.width, LOGO_BOX.height / size.height);
      left.push(new ImageRun({ type, data: bytes, transformation: { width: Math.round(size.width * scale * PX_PER_PT), height: Math.round(size.height * scale * PX_PER_PT) } }));
    }
    if (!this.branding.logo) left.push(run(this.branding.companyName, s.name));
    const leftCell = new TableCell({
      children: [para(left, AlignmentType.LEFT)],
      width: { size: 3200, type: WidthType.DXA }, margins: { ...margins(0), bottom: HEADER_CLEARANCE }, verticalAlign: VerticalAlign.CENTER,
    });
    const rightCell = new TableCell({
      children: [
        para(run(this.content.title.ar, s.titleAr, true), AlignmentType.RIGHT, { rtl: true }),
        para(run(this.content.title.en, s.titleEn), AlignmentType.RIGHT, { before: 40 }),
        para(run(`Form No. ${this.data.FormNumber}`, s.formNo), AlignmentType.RIGHT, { before: 60 }),
      ],
      width: { size: WIDTH - 3200, type: WidthType.DXA }, margins: { ...margins(0), bottom: HEADER_CLEARANCE }, verticalAlign: VerticalAlign.CENTER,
    });
    return this.table([this.row([leftCell, rightCell])], [3200, WIDTH - 3200], sides(noBorder));
  }

  private rule(): Paragraph {
    return new Paragraph({
      children: [],
      spacing: { before: 0, after: 0, line: 20, lineRule: LineRuleType.EXACT },
      border: { bottom: { style: BorderStyle.SINGLE, size: 12, color: this.accent, space: 0 } },
    });
  }

  private companyAndDate(): Table {
    const half = WIDTH / 2;
    return this.table([
      this.row([this.label('الشركة', 'COMPANY', half), this.label('التاريخ', 'DATE', half)]),
      this.row([this.value(this.data.Company, half), this.value(this.data.Date, half)], { minHeight: 460 }),
    ], [half, half], sides(lineBorder));
  }

  private employee(): Table {
    const d = this.data;
    const w = [3288, 3288, WIDTH - 6576];
    return this.table([
      this.row([this.label('الاسم', 'NAME', w[0]!), this.label('الرقم الوظيفي', 'EMPLOYEE NO.', w[1]!), this.label('رقم الهوية', 'ID NUMBER', w[2]!)]),
      this.row([this.value(d.Name, w[0]!), this.value(d.EmployeeNumber, w[1]!), this.value(d.ID, w[2]!)], { minHeight: 460 }),
      this.row([this.label('المسمى الوظيفي', 'DESIGNATION', w[0]!), this.label('الإدارة', 'DEPARTMENT', w[1]!), this.label('رقم الجوال', 'PHONE NUMBER', w[2]!)]),
      this.row([this.value(d.Designation, w[0]!), this.value(d.Department, w[1]!), this.value(d.ContactNumber, w[2]!)], { minHeight: 460 }),
    ], w, sides(lineBorder));
  }

  private assets(): Table {
    const w = [600, 1350, 1150, 2100, 2500, 1200, WIDTH - 8900];
    const labels: Array<[string, string]> = [['م', '#'], ['نوع الجهاز', 'ITEM TYPE'], ['العلامة التجارية', 'BRAND'], ['الموديل / المواصفات', 'MODEL / SPECIFICATION'], ['الرقم التسلسلي', 'SERIAL NUMBER'], ['الحالة', 'CONDITION'], ['الكمية', 'QTY']];
    const header = this.row(labels.map(([ar, en], i) => this.label(ar, en, w[i]!)), { header: true });
    const s = this.styles;
    const rows = this.data.items.map((item) => this.row([
      this.value(String(item.index), w[0]!, AlignmentType.CENTER, s.cell, 70),
      this.value(item.type, w[1]!, AlignmentType.LEFT, s.cell, 70),
      this.value(item.brand, w[2]!, AlignmentType.LEFT, s.cell, 70),
      this.value(item.spec, w[3]!, AlignmentType.LEFT, s.cell, 70),
      this.value(item.serial, w[4]!, AlignmentType.LEFT, s.mono, 70),
      this.value(item.condition, w[5]!, AlignmentType.CENTER, s.cell, 70),
      this.value(String(item.qty), w[6]!, AlignmentType.CENTER, s.cell, 70),
    ], { minHeight: 440, vertical: 70 }));
    return this.table([header, ...rows], w, sides(lineBorder));
  }

  private undertaking(): Table {
    const cell = new TableCell({
      children: [
        para(run(this.content.undertaking.ar, this.styles.undertakingAr, true), AlignmentType.JUSTIFIED, { rtl: true, after: 120, keepNext: true, indent: UNDERTAKING_PAD.x }),
        para(run(this.content.undertaking.en, this.styles.undertakingEn), AlignmentType.JUSTIFIED, { keepNext: true, indent: UNDERTAKING_PAD.x }),
      ],
      width: { size: WIDTH, type: WidthType.DXA }, margins: { top: UNDERTAKING_PAD.y, bottom: UNDERTAKING_PAD.y, left: 0, right: 0 }, verticalAlign: VerticalAlign.TOP,
      shading: { fill: tint(printShade(this.branding.accent), UNDERTAKING_TINT).slice(1), type: ShadingType.CLEAR, color: 'auto' },
    });
    const bar: IBorderOptions = { style: BorderStyle.SINGLE, size: 24, color: this.accent };
    return this.table([this.row([cell], { keepNext: true })], [WIDTH], { ...sides(noBorder), left: bar, right: bar });
  }

  private signatures(): Table {
    const s = this.styles;
    const half = WIDTH / 2;
    const block = (ar: string, en: string) => new TableCell({
      children: [
        para([run(ar, s.sigAr, true), new TextRun({ text: '   ', size: 17 }), run(en, s.sigEn)], AlignmentType.LEFT, { keepNext: true }),
        para([run('Signature / ', s.sigLine, false), run('التوقيع', s.sigLine, true), run(':', s.sigLine, false)], AlignmentType.LEFT, { before: 700, after: 160 }),
      ],
      width: { size: half, type: WidthType.DXA }, margins: margins(120), verticalAlign: VerticalAlign.TOP,
    });
    return this.table([this.row(this.content.signatures.map((sig) => block(sig.ar, sig.en)))], [half, half], sides(lineBorder));
  }

  private footer(): Footer {
    const legalName = this.data.CompanyLegalName.trim();
    const page = new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 0, after: 0 },
      children: [
        run('Page ', this.styles.footer, false),
        new TextRun({ children: [PageNumber.CURRENT], font: SANS, size: 13, color: GREY }),
        run(' of ', this.styles.footer, false),
        new TextRun({ children: [PageNumber.TOTAL_PAGES], font: SANS, size: 13, color: GREY }),
      ],
    });
    return new Footer({ children: [...(legalName ? [text(legalName, this.styles.footer, AlignmentType.CENTER)] : []), page] });
  }

  document(fonts: FontFiles): Document {
    const c = this.content;
    const embed = (bytes: Uint8Array) => bytes as unknown as Buffer;
    return new Document({
      creator: 'Nukhbawi IT',
      title: `${this.data.FormNumber} ${this.content.name}`,
      subject: `${this.content.name} for ${this.data.Name}, ${this.data.Company}`,
      fonts: [
        { name: FONT.sans, data: embed(fonts.sans), bold: embed(fonts.sansBold), characterSet: CharacterSet.ANSI },
        { name: FONT.arabic, data: embed(fonts.arabic), bold: embed(fonts.arabicBold), characterSet: CharacterSet.ARABIC },
        { name: FONT.mono, data: embed(fonts.mono), characterSet: CharacterSet.ANSI },
      ],
      styles: { default: { document: { run: { font: SANS, size: 17, color: INK } } } },
      sections: [{
        properties: { page: { size: { width: PAGE.width, height: PAGE.height }, margin: MARGIN } },
        headers: { default: new Header({ children: [this.header(), this.rule(), gap()] }) },
        footers: { default: this.footer() },
        children: [
          this.companyAndDate(), gap(),
          this.banner(c.employeeBanner.ar, c.employeeBanner.en), glue(), this.employee(), gap(),
          this.banner(c.assetsBanner.ar, c.assetsBanner.en), glue(), this.assets(), gap(),
          this.banner(c.undertakingBanner.ar, c.undertakingBanner.en, true), glue(true), this.undertaking(), gap(GAP - 20, true),
          this.banner(c.signaturesBanner.ar, c.signaturesBanner.en, true), glue(true), this.signatures(),
          gap(0),
        ],
      }],
    });
  }
}

export function buildDocumentDocx(data: DocumentData, branding: Branding, fonts: FontFiles): Promise<Blob> {
  return Packer.toBlob(new Sheet(data, branding).document(fonts));
}
