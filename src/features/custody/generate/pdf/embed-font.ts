import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, PDFHexString, PDFName, PDFPage, PDFRef, PDFString } from 'pdf-lib';
import { Shaper } from './shaper';
import { subsetTrueType } from './ttf-subset';

interface FontkitFont {
  postscriptName: string;
  unitsPerEm: number;
  ascent: number;
  descent: number;
  capHeight: number;
  xHeight: number;
  italicAngle: number;
  bbox: { minX: number; minY: number; maxX: number; maxY: number };
  post: { isFixedPitch: boolean };
  getGlyph(id: number): { advanceWidth: number };
}

const SYMBOLIC = 1 << 2;
const FIXED_PITCH = 1 << 0;

function subsetTag(): string {
  return Array.from({ length: 6 }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join('');
}

const hex4 = (n: number): string => n.toString(16).padStart(4, '0');

export class PdfFontProgram {
  readonly shaper: Shaper;
  readonly upem: number;
  readonly ascent: number;
  readonly descent: number;
  private readonly font: FontkitFont;
  private readonly ref: PDFRef;
  private readonly tag: string;
  private readonly order: number[] = [];
  private readonly subsetIds = new Map<number, number>();
  private readonly unicode = new Map<number, number[]>();
  private readonly pageKeys = new WeakMap<PDFPage, PDFName>();

  constructor(private readonly doc: PDFDocument, private readonly bytes: Uint8Array) {
    this.font = fontkit.create(bytes) as unknown as FontkitFont;
    this.shaper = new Shaper(bytes);
    this.upem = this.font.unitsPerEm;
    this.ascent = this.font.ascent;
    this.descent = Math.abs(this.font.descent);
    this.ref = doc.context.nextRef();
    this.tag = `${subsetTag()}+${this.font.postscriptName}`;
  }

  advance(gid: number): number {
    return this.font.getGlyph(gid).advanceWidth;
  }

  use(gid: number, codePoints: number[]): number {
    let id = this.subsetIds.get(gid);
    if (id === undefined) {
      this.order.push(gid);
      id = this.order.length;
      this.subsetIds.set(gid, id);
      if (codePoints.length) this.unicode.set(id, codePoints);
    }
    return id;
  }

  encode(subsetIds: number[]): PDFHexString {
    return PDFHexString.of(subsetIds.map(hex4).join(''));
  }

  key(page: PDFPage): PDFName {
    let key = this.pageKeys.get(page);
    if (!key) {
      key = page.node.newFontDictionary(this.tag, this.ref);
      this.pageKeys.set(page, key);
    }
    return key;
  }

  private toUnicodeCmap(): string {
    const chars = [...this.unicode.entries()].map(([id, cps]) => `<${hex4(id)}> <${cps.map((cp) => (cp > 0xffff ? hex4(0xd800 + ((cp - 0x10000) >> 10)) + hex4(0xdc00 + ((cp - 0x10000) & 0x3ff)) : hex4(cp))).join('')}>`);
    return [
      '/CIDInit /ProcSet findresource begin', '12 dict begin', 'begincmap',
      '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
      '/CMapName /Adobe-Identity-UCS def', '/CMapType 2 def',
      '1 begincodespacerange', '<0000><ffff>', 'endcodespacerange',
      `${chars.length} beginbfchar`, ...chars, 'endbfchar',
      'endcmap', 'CMapName currentdict /CMap defineresource pop', 'end', 'end',
    ].join('\n');
  }

  finish(): void {
    const { context } = this.doc;
    const scale = 1000 / this.upem;
    const { bytes } = subsetTrueType(this.bytes, this.order);
    const widths = this.order.map((gid) => Math.round(this.advance(gid) * scale));
    const fontStream = context.register(context.flateStream(bytes, { Length1: bytes.length }));
    const { bbox } = this.font;
    const descriptor = context.register(context.obj({
      Type: 'FontDescriptor',
      FontName: this.tag,
      Flags: SYMBOLIC | (this.font.post.isFixedPitch ? FIXED_PITCH : 0),
      FontBBox: [bbox.minX * scale, bbox.minY * scale, bbox.maxX * scale, bbox.maxY * scale],
      ItalicAngle: this.font.italicAngle,
      Ascent: this.font.ascent * scale,
      Descent: this.font.descent * scale,
      CapHeight: (this.font.capHeight || this.font.ascent) * scale,
      XHeight: (this.font.xHeight || 0) * scale,
      StemV: 0,
      FontFile2: fontStream,
    }));
    const cidFont = context.register(context.obj({
      Type: 'Font',
      Subtype: 'CIDFontType2',
      BaseFont: this.tag,
      CIDSystemInfo: { Registry: PDFString.of('Adobe'), Ordering: PDFString.of('Identity'), Supplement: 0 },
      FontDescriptor: descriptor,
      CIDToGIDMap: 'Identity',
      DW: 1000,
      W: [1, widths],
    }));
    const toUnicode = context.register(context.flateStream(this.toUnicodeCmap()));
    context.assign(this.ref, context.obj({
      Type: 'Font',
      Subtype: 'Type0',
      BaseFont: this.tag,
      Encoding: 'Identity-H',
      DescendantFonts: [cidFont],
      ToUnicode: toUnicode,
    }));
  }
}
