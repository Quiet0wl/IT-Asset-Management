import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from 'react';
import { t } from '@/i18n/translate';
import { matchesSearch } from '@/lib/list-filters';
import { PHONE_QUERY } from '@/lib/useIsPhone';
import { useScrollLock } from '@/lib/useScrollLock';
import { SearchIcon } from './icons';
import { usePopoverPosition } from './usePopoverPosition';
import styles from './Picker.module.css';

export interface PickerOption {
  value: string;
  label: string;
  disabled?: boolean;
  group?: string;
  keywords?: string;
  color?: string;
  selected?: boolean;
}

export interface PickerTriggerProps {
  ref: Ref<HTMLButtonElement>;
  onClick: () => void;
  onKeyDown: (e: KeyboardEvent<HTMLButtonElement>) => void;
  disabled?: boolean;
  'aria-haspopup': 'listbox';
  'aria-expanded': boolean;
  'aria-controls': string;
}

interface PickerProps {
  options: PickerOption[];
  value: string;
  onPick: (value: string) => void;
  trigger: (props: PickerTriggerProps) => ReactNode;
  label: string;
  disabled?: boolean;
}

const PLACEMENT = { minWidth: 240, maxHeight: 320 };

const matches = (o: PickerOption, query: string): boolean => !query.trim() || matchesSearch(`${o.label} ${o.keywords ?? ''} ${o.group ?? ''}`.toLowerCase(), query);

export function Picker({ options, value, onPick, trigger, label, disabled }: PickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [sheet, setSheet] = useState(false);
  useScrollLock(open && sheet);
  const button = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const id = useId();

  const shown = useMemo(() => options.filter((o) => matches(o, query)), [options, query]);
  const isSelected = useCallback((o: PickerOption) => o.selected ?? o.value === value, [value]);

  const close = useCallback((refocus: boolean) => {
    setOpen(false);
    setQuery('');
    if (refocus) button.current?.focus();
  }, []);

  const openWith = (text: string) => {
    if (disabled) return;
    setQuery(text);
    setSheet(window.matchMedia(PHONE_QUERY).matches);
    setOpen(true);
  };

  const away = useCallback(() => close(false), [close]);
  usePopoverPosition(open, button, pop, away, sheet ? null : PLACEMENT);

  useLayoutEffect(() => {
    if (!open) return;
    search.current?.focus({ preventScroll: true });
    const start = query ? shown.findIndex((o) => !o.disabled) : options.findIndex((o) => !o.disabled && (o.selected ?? o.value === value));
    setActive(Math.max(0, start));
  }, [open]);

  const type = (text: string) => {
    setQuery(text);
    setActive(Math.max(0, options.filter((o) => matches(o, text)).findIndex((o) => !o.disabled)));
  };

  useEffect(() => {
    if (!open) return;
    pop.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => {
      const target = e.target as Node;
      if (!pop.current?.contains(target) && !button.current?.contains(target)) close(false);
    };
    document.addEventListener('pointerdown', outside, true);
    return () => document.removeEventListener('pointerdown', outside, true);
  }, [open, close]);

  const choose = (o: PickerOption) => {
    if (o.disabled) return;
    onPick(o.value);
    close(true);
  };

  const step = (from: number, dir: 1 | -1) => {
    for (let i = from + dir; i >= 0 && i < shown.length; i += dir) if (!shown[i]?.disabled) return i;
    return from;
  };

  const onSearchKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => step(a, 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => step(a, -1)); }
    else if (e.key === 'Enter') { e.preventDefault(); const o = shown[active]; if (o) choose(o); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); }
    else if (e.key === 'Tab') close(false);
  };

  const onTriggerKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (open) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); openWith(''); }
    else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && e.key !== ' ') { e.preventDefault(); openWith(e.key); }
  };

  const listId = `${id}-list`;
  let lastGroup: string | undefined;

  return (
    <>
      {trigger({
        ref: button, onClick: () => (open ? close(false) : openWith('')), onKeyDown: onTriggerKey, disabled,
        'aria-haspopup': 'listbox', 'aria-expanded': open, 'aria-controls': listId,
      })}
      {open ? (
        <div ref={pop} popover="manual" className={[styles.pop, sheet ? styles.sheet : ''].join(' ')}>
          <div className={styles.searchRow}>
            <SearchIcon size={15} />
            <input
              ref={search} className={styles.search} value={query} onChange={(e) => type(e.target.value)} onKeyDown={onSearchKey}
              placeholder={t('Type to search')} aria-label={t('Search {what}', { what: label.toLowerCase() })} aria-controls={listId} aria-activedescendant={shown[active] ? `${id}-${active}` : undefined}
              autoComplete="off" spellCheck={false}
            />
          </div>
          <ul id={listId} role="listbox" aria-label={label} className={styles.list}>
            {shown.map((o, i) => {
              const head = o.group && o.group !== lastGroup ? o.group : null;
              lastGroup = o.group;
              return (
                <li key={`${o.group ?? ''}${o.value}`} role="none">
                  {head ? <div className={styles.group} role="presentation">{head}</div> : null}
                  <div
                    id={`${id}-${i}`} role="option" aria-selected={isSelected(o)} aria-disabled={o.disabled || undefined} data-active={i === active}
                    className={styles.option} onPointerMove={() => { if (!o.disabled && i !== active) setActive(i); }} onClick={() => choose(o)}
                  >
                    {o.color ? <span className={styles.swatch} style={{ background: o.color }} /> : null}
                    <span className={styles.text}>{o.label}</span>
                  </div>
                </li>
              );
            })}
            {!shown.length ? <li className={styles.none} role="none">{t('Nothing matches “{query}”', { query })}</li> : null}
          </ul>
        </div>
      ) : null}
    </>
  );
}
