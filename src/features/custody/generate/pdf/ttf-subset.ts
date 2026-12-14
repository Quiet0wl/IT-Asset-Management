const ARG_1_AND_2_ARE_WORDS = 0x0001;
const WE_HAVE_A_SCALE = 0x0008;
const MORE_COMPONENTS = 0x0020;
const WE_HAVE_AN_X_AND_Y_SCALE = 0x0040;
const WE_HAVE_A_TWO_BY_TWO = 0x0080;

interface Table { offset: number; length: number }

export interface TrueTypeSubset {
  bytes: Uint8Array;
  map: Map<number, number>;
}

function readTables(data: DataView): Map<string, Table> {
  const numTables = data.getUint16(4);
  const tables = new Map<string, Table>();
  for (let i = 0; i < numTables; i++) {
    const p = 12 + i * 16;
    const tag = String.fromCharCode(data.getUint8(p), data.getUint8(p + 1), data.getUint8(p + 2), data.getUint8(p + 3));
    tables.set(tag, { offset: data.getUint32(p + 8), length: data.getUint32(p + 12) });
  }
  return tables;
}

function need(tables: Map<string, Table>, tag: string): Table {
  const t = tables.get(tag);
  if (!t) throw new Error(`The font has no ${tag} table`);
  return t;
}

function checksum(bytes: Uint8Array): number {
  let sum = 0;
  for (let i = 0; i < bytes.length; i += 4) {
    sum = (sum + (((bytes[i] ?? 0) << 24) | ((bytes[i + 1] ?? 0) << 16) | ((bytes[i + 2] ?? 0) << 8) | (bytes[i + 3] ?? 0))) >>> 0;
  }
  return sum;
}

const pad4 = (n: number): number => (n + 3) & ~3;

function remapComposite(glyph: Uint8Array, idOf: (gid: number) => number): void {
  const view = new DataView(glyph.buffer, glyph.byteOffset, glyph.byteLength);
  let p = 10;
  for (;;) {
    const flags = view.getUint16(p);
    view.setUint16(p + 2, idOf(view.getUint16(p + 2)));
    p += 4 + (flags & ARG_1_AND_2_ARE_WORDS ? 4 : 2);
    if (flags & WE_HAVE_A_SCALE) p += 2;
    else if (flags & WE_HAVE_AN_X_AND_Y_SCALE) p += 4;
    else if (flags & WE_HAVE_A_TWO_BY_TWO) p += 8;
    if (!(flags & MORE_COMPONENTS)) break;
  }
}

export function subsetTrueType(font: Uint8Array, glyphIds: number[]): TrueTypeSubset {
  const data = new DataView(font.buffer, font.byteOffset, font.byteLength);
  const tables = readTables(data);
  const head = need(tables, 'head');
  const hhea = need(tables, 'hhea');
  const maxp = need(tables, 'maxp');
  const loca = need(tables, 'loca');
  const glyf = need(tables, 'glyf');
  const hmtx = need(tables, 'hmtx');
  const longLoca = data.getInt16(head.offset + 50) === 1;
  const numGlyphs = data.getUint16(maxp.offset + 4);
  const numHMetrics = data.getUint16(hhea.offset + 34);

  const glyphRange = (gid: number): [number, number] => {
    if (gid >= numGlyphs) throw new Error(`Glyph ${gid} is outside the font`);
    const start = longLoca ? data.getUint32(loca.offset + gid * 4) : data.getUint16(loca.offset + gid * 2) * 2;
    const end = longLoca ? data.getUint32(loca.offset + gid * 4 + 4) : data.getUint16(loca.offset + gid * 2 + 2) * 2;
    return [glyf.offset + start, glyf.offset + end];
  };
  const metrics = (gid: number): [number, number] => {
    const advance = data.getUint16(hmtx.offset + Math.min(gid, numHMetrics - 1) * 4);
    const lsb = gid < numHMetrics ? data.getInt16(hmtx.offset + gid * 4 + 2) : data.getInt16(hmtx.offset + numHMetrics * 4 + (gid - numHMetrics) * 2);
    return [advance, lsb];
  };

  const order: number[] = [0];
  const map = new Map<number, number>([[0, 0]]);
  const idOf = (gid: number): number => {
    let id = map.get(gid);
    if (id === undefined) { id = order.length; order.push(gid); map.set(gid, id); }
    return id;
  };
  glyphIds.forEach(idOf);

  const glyphs: Uint8Array[] = [];
  for (let i = 0; i < order.length; i++) {
    const [start, end] = glyphRange(order[i]!);
    const copy = font.slice(start, end);
    if (copy.length >= 10 && new DataView(copy.buffer, copy.byteOffset, copy.byteLength).getInt16(0) < 0) remapComposite(copy, idOf);
    glyphs.push(copy);
  }

  const count = order.length;
  const glyfOut = new Uint8Array(glyphs.reduce((n, g) => n + pad4(g.length), 0));
  const locaOut = new DataView(new ArrayBuffer((count + 1) * 4));
  let offset = 0;
  glyphs.forEach((g, i) => {
    locaOut.setUint32(i * 4, offset);
    glyfOut.set(g, offset);
    offset += pad4(g.length);
  });
  locaOut.setUint32(count * 4, offset);

  const hmtxOut = new DataView(new ArrayBuffer(count * 4));
  order.forEach((gid, i) => {
    const [advance, lsb] = metrics(gid);
    hmtxOut.setUint16(i * 4, advance);
    hmtxOut.setInt16(i * 4 + 2, lsb);
  });

  const headOut = font.slice(head.offset, head.offset + head.length);
  new DataView(headOut.buffer).setUint32(8, 0);
  new DataView(headOut.buffer).setInt16(50, 1);
  const hheaOut = font.slice(hhea.offset, hhea.offset + hhea.length);
  new DataView(hheaOut.buffer).setUint16(34, count);
  const maxpOut = font.slice(maxp.offset, maxp.offset + maxp.length);
  new DataView(maxpOut.buffer).setUint16(4, count);

  const out = new Map<string, Uint8Array>([
    ['head', headOut], ['hhea', hheaOut], ['maxp', maxpOut], ['loca', new Uint8Array(locaOut.buffer)], ['glyf', glyfOut], ['hmtx', new Uint8Array(hmtxOut.buffer)],
  ]);
  for (const tag of ['cvt ', 'fpgm', 'prep']) {
    const t = tables.get(tag);
    if (t) out.set(tag, font.slice(t.offset, t.offset + t.length));
  }

  const tags = [...out.keys()].sort();
  const directorySize = 12 + tags.length * 16;
  const total = tags.reduce((n, tag) => n + pad4(out.get(tag)!.length), directorySize);
  const bytes = new Uint8Array(total);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x00010000);
  view.setUint16(4, tags.length);
  const entrySelector = Math.floor(Math.log2(tags.length));
  const searchRange = 2 ** entrySelector * 16;
  view.setUint16(6, searchRange);
  view.setUint16(8, entrySelector);
  view.setUint16(10, tags.length * 16 - searchRange);
  let position = directorySize;
  tags.forEach((tag, i) => {
    const table = out.get(tag)!;
    const p = 12 + i * 16;
    for (let c = 0; c < 4; c++) view.setUint8(p + c, tag.charCodeAt(c));
    view.setUint32(p + 4, checksum(table));
    view.setUint32(p + 8, position);
    view.setUint32(p + 12, table.length);
    bytes.set(table, position);
    position += pad4(table.length);
  });
  const headPosition = view.getUint32(12 + tags.indexOf('head') * 16 + 8);
  view.setUint32(headPosition + 8, (0xb1b0afba - checksum(bytes)) >>> 0);

  return { bytes, map: new Map(glyphIds.map((gid) => [gid, map.get(gid)!])) };
}
