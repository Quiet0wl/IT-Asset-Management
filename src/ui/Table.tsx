import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { t } from '@/i18n/translate';
import { useScrollLock } from '@/lib/useScrollLock';
import { FilterIcon } from './icons';
import styles from './Table.module.css';

export const tableStyles = styles;

const headingText = (th: Element): string => (th.textContent ?? '').replace(/[▲▼]/g, '').trim();

const PLACEHOLDERS = ['—', '-', 'None', 'Not set', 'No serial', 'No contact', 'None recorded', 'Nothing for it'];
const isPlaceholder = (text: string): boolean => PLACEHOLDERS.some((p) => p.toLowerCase() === text.toLowerCase() || t(p) === text);
const blank = (text: string | null): string => (text ?? '').replace(/ /g, ' ').trim();

function markEmpty(cell: Element) {
  const placeholders = [...cell.querySelectorAll('.muted')].filter((el) => isPlaceholder(blank(el.textContent)));
  const rest = placeholders.reduce((text, el) => text.replace(blank(el.textContent), ''), blank(cell.textContent));
  const empty = !blank(rest) && !cell.querySelector('a, button, svg, img, input');
  if (empty) cell.setAttribute('data-empty', ''); else cell.removeAttribute('data-empty');
  for (const el of placeholders) if (empty) el.removeAttribute('data-placeholder'); else el.setAttribute('data-placeholder', '');
}

export function TableWrap({ children, foot, cards = true }: { children: ReactNode; foot?: ReactNode; cards?: boolean }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  useScrollLock(filtersOpen);

  useLayoutEffect(() => {
    if (!cards || !wrap.current) return;
    for (const table of wrap.current.querySelectorAll('table')) {
      table.querySelector(':scope > thead')?.setAttribute('data-title', t('Sort and filter'));
      const headings = [...table.querySelectorAll(':scope > thead > tr > th')].map(headingText);
      for (const row of table.querySelectorAll(':scope > tbody > tr')) {
        let column = 0;
        for (const cell of row.children) {
          const label = headings[column] ?? '';
          if (label) cell.setAttribute('data-label', label); else cell.removeAttribute('data-label');
          markEmpty(cell);
          column += (cell as HTMLTableCellElement).colSpan || 1;
        }
      }
    }
  });

  useEffect(() => {
    if (!filtersOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('[popover]:popover-open')) setFiltersOpen(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [filtersOpen]);

  return (
    <div
      ref={wrap}
      className={[styles.wrap, cards ? styles.cards : '', filtersOpen ? styles.filtersOpen : ''].join(' ')}
      onClick={(e) => { if (filtersOpen && e.target === wrap.current) setFiltersOpen(false); }}
    >
      {cards ? (
        <button type="button" className={styles.filterToggle} onClick={() => setFiltersOpen((open) => !open)} aria-expanded={filtersOpen}>
          {filtersOpen ? t('Done') : <><FilterIcon size={15} />{t('Filter')}</>}
        </button>
      ) : null}
      {children}
      {foot ? <div className={styles.foot}>{foot}</div> : null}
    </div>
  );
}

export function Table({ children, compact }: { children: ReactNode; compact?: boolean }) {
  return <table className={[styles.table, compact ? styles.compact : ''].join(' ')}>{children}</table>;
}
