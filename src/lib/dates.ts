import type { Language } from '@/data/types';
import { ARABIC_LOCALE, getLanguage } from '@/i18n/language';

export function today(): string {
  const d = new Date();
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
}

export function formatDate(iso: string | null | undefined, language: Language = getLanguage()): string {
  if (!iso) return '';
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
  if (Number.isNaN(d.getTime())) return iso;
  return language === 'ar'
    ? d.toLocaleDateString(ARABIC_LOCALE, { day: 'numeric', month: 'long', year: 'numeric' })
    : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatDateTime(iso: string | null | undefined, language: Language = getLanguage()): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return language === 'ar'
    ? d.toLocaleString(ARABIC_LOCALE, { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    : d.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function dateParts(iso: string): { day: string; month: string; year: string; dmy: string } {
  const [year = '', month = '', day = ''] = iso.split('-');
  return { day, month, year, dmy: `${day}/${month}/${year}` };
}

export function isValidDate(iso: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) && !Number.isNaN(new Date(`${iso}T00:00:00`).getTime());
}
