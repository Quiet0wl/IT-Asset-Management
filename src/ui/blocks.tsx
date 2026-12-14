import type { ReactNode } from 'react';
import { Link } from 'react-router';
import styles from './blocks.module.css';
import { Button } from './Button';
import { BackIcon, WarningIcon } from './icons';
import { num, t } from '@/i18n/translate';
import { initials } from '@/lib/format';

export function PageHeader({ title, actions, crumb }: { title: ReactNode; actions?: ReactNode; crumb?: { to: string; label: string } }) {
  return (
    <>
      {crumb ? <Link to={crumb.to} className={styles.crumb}><BackIcon size={15} />{crumb.label}</Link> : null}
      <div className={styles.pageHead}>
        <h1 className={styles.pageTitle}>{title}</h1>
        {actions ? <div className={styles.pageActions}>{actions}</div> : null}
      </div>
    </>
  );
}

export function Stats({ children }: { children: ReactNode }) {
  return <div className={styles.stats}>{children}</div>;
}

export function Stat({ value, label, tone, to }: { value: ReactNode; label: string; tone?: 'main' | 'bad' | 'warn'; to?: string }) {
  const cls = [styles.stat, tone === 'main' ? styles.statMain : '', tone === 'bad' ? styles.statBad : '', tone === 'warn' ? styles.statWarn : ''].join(' ');
  const inner = <><span className={styles.statValue}>{typeof value === 'number' ? num(value) : value}</span><span className={styles.statLabel}>{label}</span></>;
  return to ? <Link to={to} className={[cls, styles.statLink].join(' ')}>{inner}</Link> : <div className={cls}>{inner}</div>;
}

export function Panel({ title, actions, children, className }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={[styles.panel, className ?? ''].join(' ')}>
      {title || actions ? <div className={styles.panelHead}><h2 className={styles.panelTitle}>{title}</h2>{actions ? <div>{actions}</div> : null}</div> : null}
      {children}
    </section>
  );
}

export function PanelBody({ children }: { children: ReactNode }) {
  return <div className={styles.panelBody}>{children}</div>;
}

export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className={styles.empty}>
      <span className={styles.emptyTitle}>{title}</span>
      {children}
      {action ? <div className={styles.emptyAction}>{action}</div> : null}
    </div>
  );
}

export function ErrorBlock({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className={styles.errorBlock} role="alert">
      <WarningIcon />
      <p>{message}</p>
      {onRetry ? <Button size="sm" onClick={onRetry}>{t('Try again')}</Button> : null}
    </div>
  );
}

export function Loading({ label }: { label?: string }) {
  return <div className={styles.loading} role="status"><span className={styles.spinner} aria-hidden />{label ?? t('Loading')}</div>;
}

export function DefinitionList({ children }: { children: ReactNode }) {
  return <dl className={styles.dl}>{children}</dl>;
}

export function Toolbar({ children, end }: { children: ReactNode; end?: ReactNode }) {
  return <div className={styles.toolbar}>{children}{end ? <div className={styles.toolbarEnd}>{end}</div> : null}</div>;
}
export const toolbarSearchClass = styles.toolbarSearch;

export interface SegmentOption<T extends string> { value: T; label: string; count?: number }
export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: SegmentOption<T>[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className={styles.seg} role="tablist" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="tab" className={styles.segBtn} aria-selected={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}{o.count !== undefined ? <span className={styles.segCount}>{num(o.count)}</span> : null}
        </button>
      ))}
    </div>
  );
}

export function Avatar({ name }: { name: string }) {
  return <span className={styles.avatar} aria-hidden>{initials(name)}</span>;
}
