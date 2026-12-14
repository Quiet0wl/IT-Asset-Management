import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { usePopoverPosition } from './usePopoverPosition';
import styles from './Menu.module.css';

export interface MenuItem {
  label: ReactNode;
  onSelect: () => void;
  selected?: boolean;
  danger?: boolean;
  disabled?: boolean;
  title?: string;
  separatorBefore?: boolean;
}

interface MenuProps {
  trigger: (props: { onClick: () => void; 'aria-expanded': boolean; 'aria-haspopup': 'menu'; 'aria-controls': string }) => ReactNode;
  items: MenuItem[];
  align?: 'left' | 'right';
  direction?: 'down' | 'up';
}

export function Menu({ trigger, items, align = 'right', direction = 'down' }: MenuProps) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const id = useId();
  const close = useCallback(() => setOpen(false), []);
  usePopoverPosition(open, wrap, list, close, { align: align === 'left' ? 'start' : 'end', direction, gap: 6 });

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey); };
  }, [open]);

  return (
    <div className={styles.wrap} ref={wrap}>
      {trigger({ onClick: () => setOpen((v) => !v), 'aria-expanded': open, 'aria-haspopup': 'menu', 'aria-controls': id })}
      {open ? (
        <ul ref={list} id={id} role="menu" popover="manual" className={styles.menu}>
          {items.map((item, i) => (
            <li key={i} role="none">
              {item.separatorBefore ? <div className={styles.sep} role="separator" /> : null}
              <button
                type="button"
                role="menuitem"
                className={[styles.item, item.danger ? styles.danger : ''].join(' ')}
                aria-selected={item.selected}
                disabled={item.disabled}
                title={item.disabled ? undefined : item.title}
                onClick={() => { setOpen(false); item.onSelect(); }}
              >
                {item.disabled && item.title ? <span>{item.label}<span className={styles.reason}>{item.title}</span></span> : item.label}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
