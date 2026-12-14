import { AR, AR_PLURALS, type ArabicPlural } from './ar';
import { ARABIC_LOCALE, getLanguage } from './language';

export type TextValues = Record<string, string | number>;

export function num(n: number): string {
  return getLanguage() === 'ar' ? n.toLocaleString(ARABIC_LOCALE, { useGrouping: false, maximumFractionDigits: 2 }) : String(n);
}

export function fill(template: string, values: TextValues): string {
  return template.replace(/\{(\w+)\}/g, (place, name: string) => {
    const value = values[name];
    return value === undefined ? place : typeof value === 'number' ? num(value) : value;
  });
}

export function t(text: string, values?: TextValues): string {
  const template = getLanguage() === 'ar' ? AR[text] ?? text : text;
  return values ? fill(template, values) : template;
}

const arabicRules = new Intl.PluralRules('ar');

export function tn(n: number, one: string, many = `${one}s`): string {
  if (getLanguage() !== 'ar') return `${n} ${n === 1 ? one : many}`;
  const forms: ArabicPlural | undefined = AR_PLURALS[one];
  if (!forms) return `${num(n)} ${t(n === 1 ? one : many)}`;
  const kind = arabicRules.select(n) as keyof ArabicPlural;
  return fill(forms[kind] ?? forms.other, { n });
}
