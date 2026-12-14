import { AppError } from '@/lib/errors';
import type { LogoBitmap } from '../branding';

const RASTER_WIDTH = 800;

function isSvg(blob: Blob): boolean {
  return blob.type === 'image/svg+xml' || (blob instanceof File && blob.name.toLowerCase().endsWith('.svg'));
}

async function rasterise(svg: Blob): Promise<Uint8Array> {
  const url = URL.createObjectURL(svg);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new AppError('The SVG logo could not be drawn. Try a PNG instead.'));
      img.src = url;
    });
    const ratio = image.naturalHeight / image.naturalWidth || 1;
    const canvas = document.createElement('canvas');
    canvas.width = RASTER_WIDTH;
    canvas.height = Math.round(RASTER_WIDTH * ratio);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new AppError('The browser could not draw the SVG logo.');
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!png) throw new AppError('The SVG logo could not be converted.');
    return new Uint8Array(await png.arrayBuffer());
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function logoBitmap(blob: Blob | null): Promise<LogoBitmap | null> {
  if (!blob) return null;
  if (isSvg(blob)) return { bytes: await rasterise(blob), type: 'png' };
  if (blob.type === 'image/jpeg') return { bytes: new Uint8Array(await blob.arrayBuffer()), type: 'jpg' };
  return { bytes: new Uint8Array(await blob.arrayBuffer()), type: 'png' };
}
