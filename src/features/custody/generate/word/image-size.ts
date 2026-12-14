export interface ImageSize {
  width: number;
  height: number;
}

function pngSize(view: DataView): ImageSize {
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

function jpegSize(view: DataView): ImageSize {
  let p = 2;
  while (p + 9 < view.byteLength) {
    if (view.getUint8(p) !== 0xff) throw new Error('Invalid JPEG data');
    const marker = view.getUint8(p + 1);
    const isFrame = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isFrame) return { height: view.getUint16(p + 5), width: view.getUint16(p + 7) };
    p += 2 + view.getUint16(p + 2);
  }
  throw new Error('JPEG dimensions not found');
}

export function imageSize(bytes: Uint8Array, type: 'png' | 'jpg'): ImageSize {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return type === 'png' ? pngSize(view) : jpegSize(view);
}
