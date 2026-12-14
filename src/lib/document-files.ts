import { isArabic } from '@/i18n/language';
import { num, t } from '@/i18n/translate';

const TYPES: Record<string, string> = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

export const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024;
export const DOCUMENT_ACCEPT = '.pdf,.jpg,.jpeg,.png,.webp';

const extension = (name: string): string => (name.includes('.') ? name.split('.').pop()!.toLowerCase() : '');

export function documentFileType(name: string): string | null {
  return TYPES[extension(name)] ?? null;
}

export function documentFileProblem(file: { name: string; size: number }): string | null {
  if (!documentFileType(file.name)) return t('Not a PDF or an image (JPG, PNG, WebP)');
  if (file.size > MAX_DOCUMENT_BYTES) return t('Larger than {size} MB', { size: 20 });
  if (file.size === 0) return t('The file is empty');
  return null;
}

export function fileSize(bytes: number): string {
  if (bytes < 1024 * 1024) return t('{size} KB', { size: Math.max(1, Math.round(bytes / 1024)) });
  const mb = (bytes / 1024 / 1024).toFixed(1);
  return t('{size} MB', { size: isArabic() ? num(Number(mb)) : mb });
}

export const documentExtension = (name: string): string => extension(name) || 'pdf';
