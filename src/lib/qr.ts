export async function qrSvg(text: string): Promise<string> {
  const QRCode = await import('qrcode');
  return QRCode.toString(text, { type: 'svg', errorCorrectionLevel: 'M', margin: 1 });
}

export function itemUrl(itemId: string): string {
  return `${window.location.origin}/items/${itemId}`;
}
