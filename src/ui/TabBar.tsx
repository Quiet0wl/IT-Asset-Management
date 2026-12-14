import { Link } from 'react-router';
import styles from './TabBar.module.css';

export interface Tab { to: string; label: string }

export function TabBar({ tabs, active, label }: { tabs: Tab[]; active: string; label: string }) {
  return (
    <nav className={styles.tabs} aria-label={label}>
      {tabs.map((t) => (
        <Link key={t.to} to={t.to} className={[styles.tab, t.to === active ? styles.tabActive : ''].join(' ')} aria-current={t.to === active ? 'page' : undefined}>{t.label}</Link>
      ))}
    </nav>
  );
}
