import { isArabic } from '@/i18n/language';
import { localValue, splitBilingual } from '@/i18n/values';
import styles from './BilingualText.module.css';

export function BilingualText({ text, arabic = '', both = false }: { text: string; arabic?: string; both?: boolean }) {
  if (!both) return <>{localValue(text, arabic)}</>;
  const parts = splitBilingual(text);
  if (!parts) return <>{text}</>;
  const english = <span>{parts.english}</span>;
  const inArabic = <bdi dir="rtl">{parts.arabic}</bdi>;
  return (
    <span className={styles.both}>
      {isArabic() ? inArabic : english}
      <span className={styles.dash}> - </span>
      {isArabic() ? english : inArabic}
    </span>
  );
}
