import { PDFArray, PDFHexString, PDFNumber, PDFOperator, PDFOperatorNames, rgb, type PDFPage, type RGB } from 'pdf-lib';
import { beginText, endText, setFillingRgbColor, setFontAndSize, setTextMatrix } from 'pdf-lib';
import { embeddingLevels, fontRuns, levelRuns, paragraphIsRtl, runIsArabic, visualOrder, type Direction } from './bidi';
import type { PdfFontProgram } from './embed-font';
import type { ShapedGlyph } from './shaper';

export function hex(value: string): RGB {
  const n = parseInt(value.slice(1), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

export type Face = 'sans' | 'sansBold' | 'mono';
export type Align = 'left' | 'center' | 'right' | 'justify';

export interface Style {
  face: Face;
  size: number;
  color: RGB;
  spacing?: number;
}

export interface Run {
  text: string;
  style: Style;
  gap?: number;
}

export interface Para {
  runs: Run[];
  align: Align;
  dir?: 'ltr' | 'rtl';
  before?: number;
  after?: number;
}

export interface Fonts {
  sans: PdfFontProgram;
  sansBold: PdfFontProgram;
  mono: PdfFontProgram;
  arabic: PdfFontProgram;
  arabicBold: PdfFontProgram;
}

interface Piece {
  text: string;
  style: Style;
  gap: number;
}

interface Segment {
  level: number;
  width: number;
  font?: PdfFontProgram;
  style?: Style;
  text?: string;
  glyphs?: ShapedGlyph[];
  tracking?: number;
}

export interface Line {
  segments: Segment[];
  width: number;
  ascent: number;
  height: number;
  spaces: number;
}

export const para = (text: string, style: Style, align: Align = 'left', extra: Partial<Para> = {}): Para => ({ runs: [{ text, style }], align, ...extra });

const isSpace = (seg: Segment, g: ShapedGlyph): boolean => seg.text?.[g.cluster] === ' ';

export class TextEngine {
  private readonly cache = new Map<string, number>();

  constructor(private readonly fonts: Fonts) {}

  private fontFor(style: Style, arabic: boolean): PdfFontProgram {
    if (arabic) return style.face === 'sansBold' ? this.fonts.arabicBold : this.fonts.arabic;
    return this.fonts[style.face];
  }

  private metrics(font: PdfFontProgram, size: number): { ascent: number; descent: number } {
    return { ascent: (font.ascent / font.upem) * size, descent: (font.descent / font.upem) * size };
  }

  private segments(text: string, style: Style, dir: Direction, baseLevel: number): Segment[] {
    const levels = embeddingLevels(text, dir);
    const out: Segment[] = [];
    for (const levelRun of levelRuns(levels, 0, text.length)) {
      for (const range of fontRuns(text, levelRun)) {
        const arabic = runIsArabic(text, range);
        const font = this.fontFor(style, arabic);
        const slice = text.slice(range.start, range.end);
        const glyphs = font.shaper.shape(slice, range.level % 2 === 1).map((g) => ({ ...g, cluster: g.cluster }));
        const tracking = !arabic && style.spacing ? (style.spacing / style.size) * font.upem : 0;
        const units = glyphs.reduce((n, g) => n + g.ax, 0) + tracking * Math.max(0, glyphs.length - 1);
        out.push({ level: range.level, width: (units / font.upem) * style.size, font, style, text: slice, glyphs, tracking });
      }
    }
    return out.length ? out : [{ level: baseLevel, width: 0 }];
  }

  private wordWidth(word: string, style: Style): number {
    const key = `${style.face}|${style.size}|${style.spacing ?? 0}|${word}`;
    let width = this.cache.get(key);
    if (width === undefined) {
      width = this.segments(word, style, 'auto', 0).reduce((n, s) => n + s.width, 0);
      this.cache.set(key, width);
    }
    return width;
  }

  private spaceWidth(style: Style): number {
    return this.wordWidth(' ', style);
  }

  private words(p: Para): Piece[] {
    const out: Piece[] = [];
    for (const run of p.runs) {
      run.text.split(/\s+/).filter(Boolean).forEach((text, i) => out.push({ text, style: run.style, gap: i === 0 ? run.gap ?? 0 : 0 }));
    }
    return out;
  }

  private lineWidth(words: Piece[]): number {
    return words.reduce((n, w, i) => n + (i ? this.spaceWidth(w.style) : 0) + w.gap + this.wordWidth(w.text, w.style), 0);
  }

  private shapeLine(words: Piece[], dir: Direction, rtl: boolean): Line {
    const baseLevel = rtl ? 1 : 0;
    const segments: Segment[] = [];
    let ascent = 0;
    let descent = 0;
    let spaces = 0;
    let i = 0;
    while (i < words.length) {
      const style = words[i]!.style;
      const gap = words[i]!.gap;
      let j = i;
      while (j < words.length && words[j]!.style === style && (j === i || words[j]!.gap === 0)) j++;
      const text = words.slice(i, j).map((w) => w.text).join(' ');
      if (gap) segments.push({ level: baseLevel, width: gap });
      if (i > 0) segments.push({ level: baseLevel, width: this.spaceWidth(style) });
      for (const seg of this.segments(text, style, dir, baseLevel)) {
        segments.push(seg);
        if (seg.font && seg.style) {
          const m = this.metrics(seg.font, seg.style.size);
          ascent = Math.max(ascent, m.ascent);
          descent = Math.max(descent, m.descent);
          spaces += seg.glyphs?.filter((g) => isSpace(seg, g)).length ?? 0;
        }
      }
      i = j;
    }
    if (!segments.some((s) => s.font)) {
      const style = words[0]?.style;
      if (style) {
        const m = this.metrics(this.fontFor(style, false), style.size);
        ascent = m.ascent;
        descent = m.descent;
      }
    }
    return { segments: visualOrder(segments), width: segments.reduce((n, s) => n + s.width, 0), ascent, height: ascent + descent, spaces };
  }

  private direction(p: Para): { dir: Direction; rtl: boolean } {
    const dir: Direction = p.dir ?? 'auto';
    return { dir, rtl: paragraphIsRtl(p.runs.map((r) => r.text).join(' '), dir) };
  }

  layout(p: Para, maxWidth: number): Line[] {
    const { dir, rtl } = this.direction(p);
    const words = this.words(p);
    const lines: Line[] = [];
    let current: Piece[] = [];
    for (const w of words) {
      if (current.length && this.lineWidth([...current, w]) > maxWidth) {
        lines.push(this.shapeLine(current, dir, rtl));
        current = [];
      }
      current.push(w);
    }
    if (current.length || !lines.length) lines.push(this.shapeLine(current.length ? current : words.slice(0, 0), dir, rtl));
    if (!lines[0]?.segments.some((s) => s.font) && p.runs[0]) {
      const m = this.metrics(this.fontFor(p.runs[0].style, false), p.runs[0].style.size);
      lines[0] = { segments: [], width: 0, ascent: m.ascent, height: m.ascent + m.descent, spaces: 0 };
    }
    return lines;
  }

  height(p: Para, maxWidth: number): number {
    return (p.before ?? 0) + this.layout(p, maxWidth).reduce((n, l) => n + l.height, 0) + (p.after ?? 0);
  }

  private emit(page: PDFPage, seg: Segment, x: number, baseline: number, extraPerSpace: number): number {
    const { font, style, glyphs, text } = seg;
    if (!font || !style || !glyphs || text === undefined) return seg.width;
    const scale = style.size / font.upem;
    const extraUnits = extraPerSpace / scale;
    const tracking = seg.tracking ?? 0;
    const { context } = page.doc;
    const ops: PDFOperator[] = [beginText(), setFontAndSize(font.key(page), style.size), setFillingRgbColor(style.color.red, style.color.green, style.color.blue)];
    const clusters = [...new Set(glyphs.map((g) => g.cluster))].sort((a, b) => a - b);
    const codePointsOf = (cluster: number): number[] => {
      const next = clusters[clusters.indexOf(cluster) + 1] ?? text.length;
      return [...text.slice(cluster, next)].map((ch) => ch.codePointAt(0) ?? 0);
    };
    let pen = 0;
    let tjStart = 0;
    let tj: Array<PDFHexString | PDFNumber> = [];
    const flush = () => {
      if (!tj.length) return;
      const array = PDFArray.withContext(context);
      tj.forEach((item) => array.push(item));
      ops.push(setTextMatrix(1, 0, 0, 1, x + tjStart * scale, baseline), PDFOperator.of(PDFOperatorNames.ShowTextAdjusted, [array]));
      tj = [];
    };
    glyphs.forEach((g, i) => {
      const id = font.use(g.gid, codePointsOf(g.cluster));
      const advance = g.ax + (i < glyphs.length - 1 ? tracking : 0) + (isSpace(seg, g) ? extraUnits : 0);
      if (g.dx || g.dy) {
        flush();
        ops.push(setTextMatrix(1, 0, 0, 1, x + (pen + g.dx) * scale, baseline + g.dy * scale), PDFOperator.of(PDFOperatorNames.ShowText, [font.encode([id])]));
        pen += advance;
        tjStart = pen;
        return;
      }
      if (!tj.length) tjStart = pen;
      tj.push(font.encode([id]));
      const adjust = ((font.advance(g.gid) - advance) * 1000) / font.upem;
      if (Math.abs(adjust) > 0.01) tj.push(PDFNumber.of(Math.round(adjust * 100) / 100));
      pen += advance;
    });
    flush();
    ops.push(endText());
    page.pushOperators(...ops);
    return pen * scale;
  }

  draw(page: PDFPage, p: Para, x: number, top: number, maxWidth: number): number {
    const { rtl } = this.direction(p);
    const lines = this.layout(p, maxWidth);
    let y = top - (p.before ?? 0);
    lines.forEach((line, index) => {
      const baseline = y - line.ascent;
      const justify = p.align === 'justify' && index < lines.length - 1 && line.spaces > 0;
      const extra = justify ? (maxWidth - line.width) / line.spaces : 0;
      const atEnd = p.align === 'right' || (rtl && (p.align === 'left' || p.align === 'justify'));
      let pen = x + (justify ? 0 : p.align === 'center' ? (maxWidth - line.width) / 2 : atEnd ? maxWidth - line.width : 0);
      for (const seg of line.segments) pen += this.emit(page, seg, pen, baseline, extra);
      y -= line.height;
    });
    return top - y + (p.after ?? 0);
  }
}
