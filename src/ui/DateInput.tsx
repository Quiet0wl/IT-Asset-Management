import { useEffect, useRef, useState } from 'react';
import { isArabic } from '@/i18n/language';
import { t } from '@/i18n/translate';
import { CalendarIcon } from './icons';
import styles from './controls.module.css';

interface DateInputProps {
  value: string;
  onChange: (value: string) => void;
  min?: string;
  max?: string;
  id?: string;
  disabled?: boolean;
  'aria-label'?: string;
}

const toText = (iso: string): string => (/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '');

function toIso(text: string): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text);
  if (!m) return null;
  const [, d = '', mo = '', y = ''] = m;
  const date = new Date(Number(y), Number(mo) - 1, Number(d));
  return date.getFullYear() === Number(y) && date.getMonth() === Number(mo) - 1 && date.getDate() === Number(d) ? `${y}-${mo}-${d}` : null;
}

export function DateInput({ value, onChange, min, max, id, disabled, 'aria-label': ariaLabel }: DateInputProps) {
  const [text, setText] = useState(() => toText(value));
  const picker = useRef<HTMLInputElement>(null);

  useEffect(() => { setText((current) => (toIso(current) === value ? current : toText(value))); }, [value]);

  const type = (raw: string) => {
    const digits = raw.replace(/\D/g, '').slice(0, 8);
    const next = [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)].filter(Boolean).join('/');
    setText(next);
    if (!digits) onChange('');
    else { const iso = toIso(next); if (iso) onChange(iso); }
  };

  const openCalendar = () => {
    const el = picker.current;
    if (!el) return;
    try { el.showPicker(); } catch { el.focus(); }
  };

  return (
    <span className={styles.dateWrap}>
      <input
        id={id} className={styles.control} value={text} onChange={(e) => type(e.target.value)} placeholder={t('dd/mm/yyyy')} inputMode="numeric"
        aria-label={ariaLabel} disabled={disabled} autoComplete="off" maxLength={10}
        dir={isArabic() ? 'ltr' : undefined}
        aria-invalid={text.length === 10 && !toIso(text) ? true : undefined}
      />
      <button type="button" className={styles.dateButton} onClick={openCalendar} disabled={disabled} aria-label={t('Open the calendar')} title={t('Open the calendar')}><CalendarIcon size={16} /></button>
      <input ref={picker} type="date" className={styles.datePicker} tabIndex={-1} aria-hidden value={value} min={min} max={max} onChange={(e) => { onChange(e.target.value); setText(toText(e.target.value)); }} />
    </span>
  );
}
