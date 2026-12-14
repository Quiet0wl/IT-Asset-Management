import * as hb from 'harfbuzzjs';

export interface ShapedGlyph {
  gid: number;
  cluster: number;
  ax: number;
  dx: number;
  dy: number;
}

export class Shaper {
  private readonly font: hb.Font;
  readonly upem: number;

  constructor(bytes: Uint8Array) {
    const face = new hb.Face(new hb.Blob(bytes));
    this.upem = face.upem;
    this.font = new hb.Font(face);
    this.font.setScale(this.upem, this.upem);
  }

  shape(text: string, rtl: boolean): ShapedGlyph[] {
    const buffer = new hb.Buffer();
    buffer.addText(text);
    buffer.guessSegmentProperties();
    buffer.setDirection(rtl ? hb.Direction.RTL : hb.Direction.LTR);
    hb.shape(this.font, buffer);
    return buffer.getGlyphInfosAndPositions().map((g) => ({ gid: g.codepoint, cluster: g.cluster, ax: g.xAdvance ?? 0, dx: g.xOffset ?? 0, dy: g.yOffset ?? 0 }));
  }
}
