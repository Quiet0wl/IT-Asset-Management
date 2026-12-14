import type { Language } from '@/data/types';

let current: Language = 'en';

export const getLanguage = (): Language => current;
export const isArabic = (): boolean => current === 'ar';

export const ARABIC_LOCALE = 'ar-EG-u-nu-arab-ca-gregory';

export function applyLanguage(language: Language): void {
  current = language;
  const root = document.documentElement;
  root.lang = language;
  root.dir = language === 'ar' ? 'rtl' : 'ltr';
}
