import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { APP_VERSION } from '@/app/version';
import { ACTIVITY_SHOWN } from '@/app/features';
import { useSession } from '@/app/providers/SessionProvider';
import { useTheme } from '@/app/providers/ThemeProvider';
import { useLanguage } from '@/app/providers/LanguageProvider';
import { useDataSource } from '@/data/DataSourceContext';
import { t } from '@/i18n/translate';
import { localValue } from '@/i18n/values';
import { Avatar } from '@/ui/blocks';
import { CloseIcon, LanguageIcon, MenuIcon, MoonIcon, SearchIcon, SettingsIcon, SignOutIcon, SunIcon } from '@/ui/icons';
import { useToast } from '@/ui/Toast';
import { canOpen } from '@/lib/access';
import { seesCompanies } from '@/lib/permissions';
import { errorMessage } from '@/lib/errors';
import { useScrollLock } from '@/lib/useScrollLock';
import logo from '@/features/auth/nukhbawi-logo.png';
import { CompanySwitcher } from './CompanySwitcher';
import { NAV } from './nav';
import { SearchResults, useSidebarSearch } from './SidebarSearch';
import styles from './MobileShell.module.css';

const TABS = ['/', '/employees', '/inventory'];

export function MobileShell() {
  const { access } = useSession();
  const { pathname } = useLocation();
  const [sheet, setSheet] = useState<'more' | 'search' | null>(null);
  const pages = NAV.filter(({ to }) => canOpen(access, to) && (ACTIVITY_SHOWN || to !== '/activity'));
  const tabs = pages.filter(({ to }) => TABS.includes(to));
  const rest = pages.filter(({ to }) => !TABS.includes(to));
  const inMore = rest.some(({ to }) => pathname === to || pathname.startsWith(`${to}/`));

  const tab = ({ to, label, icon: Icon, end }: (typeof NAV)[number]) => (
    <NavLink key={to} to={to} end={end} className={({ isActive }) => [styles.tab, isActive ? styles.tabOn : ''].join(' ')}>
      <Icon size={22} /><span>{label === 'Overview' ? t('Home') : t(label)}</span>
    </NavLink>
  );

  return (
    <div className={styles.app}>
      <header className={styles.bar}>
        <img className={styles.logo} src={logo} alt="" />
        <span className={styles.title}>Nukhbawi IT</span>
        {seesCompanies(access.levels) ? <div className={styles.company}><CompanySwitcher /></div> : null}
      </header>
      <main className={styles.content}>
        <Outlet />
      </main>
      <nav className={styles.tabs} aria-label={t('Pages')}>
        {tabs.slice(0, 2).map(tab)}
        <button type="button" className={styles.searchTab} onClick={() => setSheet('search')} aria-label={t('Search all companies')}>
          <SearchIcon size={24} />
        </button>
        {tabs.slice(2).map(tab)}
        <button type="button" className={[styles.tab, inMore || sheet === 'more' ? styles.tabOn : ''].join(' ')} onClick={() => setSheet('more')}>
          <MenuIcon size={22} /><span>{t('More')}</span>
        </button>
      </nav>
      {sheet === 'more' ? <MoreSheet pages={rest} onClose={() => setSheet(null)} /> : null}
      {sheet === 'search' ? <SearchScreen onClose={() => setSheet(null)} /> : null}
    </div>
  );
}

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useScrollLock(true);
  return (
    <div className={styles.overlay} onClick={onClose} role="presentation">
      <section className={styles.sheet} role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className={styles.grab} aria-hidden />
        <div className={styles.sheetHead}>
          <h2>{title}</h2>
          <button type="button" className={styles.iconBtn} onClick={onClose} aria-label={t('Close')}><CloseIcon size={18} /></button>
        </div>
        {children}
      </section>
    </div>
  );
}

function MoreSheet({ pages, onClose }: { pages: typeof NAV; onClose: () => void }) {
  const { profile, access, signOut } = useSession();
  const { theme, toggle } = useTheme();
  const { language, setLanguage } = useLanguage();
  const navigate = useNavigate();
  const source = useDataSource();
  const toast = useToast();

  const onSignOut = async () => {
    try { await signOut(); } catch (err) { toast.error(errorMessage(err)); }
  };

  return (
    <Sheet title={t('More')} onClose={onClose}>
      {profile ? (
        <div className={styles.me}>
          <Avatar name={profile.displayName || profile.email} />
          <span className={styles.meName}>{profile.displayName || profile.email}{profile.position ? <small>{localValue(profile.position)}</small> : null}</span>
          {canOpen(access, '/settings') ? (
            <button type="button" className={styles.iconBtn} onClick={() => { onClose(); navigate('/settings'); }} aria-label={t('Settings')} title={t('Settings')}><SettingsIcon size={20} /></button>
          ) : null}
        </div>
      ) : null}
      <div className={styles.list}>
        {pages.map(({ to, label, icon: Icon }) => (
          <NavLink key={to} to={to} className={({ isActive }) => [styles.item, isActive ? styles.itemOn : ''].join(' ')} onClick={onClose}>
            <Icon size={20} /><span>{t(label)}</span>
          </NavLink>
        ))}
      </div>
      <div className={styles.list}>
        <button type="button" className={styles.item} onClick={toggle}>{theme === 'dark' ? <SunIcon size={20} /> : <MoonIcon size={20} />}<span>{theme === 'dark' ? t('Light theme') : t('Dark theme')}</span></button>
        <button type="button" className={styles.item} onClick={() => setLanguage(language === 'en' ? 'ar' : 'en')}><LanguageIcon size={20} /><span lang={language === 'en' ? 'ar' : 'en'}>{language === 'en' ? 'العربية' : 'English'}</span></button>
        <button type="button" className={[styles.item, styles.danger].join(' ')} onClick={() => void onSignOut()}><SignOutIcon size={20} /><span>{t('Sign out')}</span></button>
      </div>
      <p className={styles.version}>{source.mode === 'prototype' ? t('Version {version}, prototype', { version: APP_VERSION }) : t('Version {version}', { version: APP_VERSION })}</p>
    </Sheet>
  );
}

function SearchScreen({ onClose }: { onClose: () => void }) {
  const { query, setQuery, input } = useSidebarSearch();
  const { pathname } = useLocation();
  const [opened] = useState(pathname);
  useScrollLock(true);
  useEffect(() => { if (pathname !== opened) onClose(); }, [pathname, opened, onClose]);

  return (
    <div className={styles.search} role="dialog" aria-modal="true" aria-label={t('Search all companies')}>
      <div className={styles.searchHead}>
        <div className={styles.searchField}>
          <SearchIcon size={18} />
          <input ref={input} autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('Search all companies')} aria-label={t('Search all companies')} autoComplete="off" spellCheck={false} enterKeyHint="search"
            onKeyDown={(e) => { if (e.key === 'Enter') document.querySelector<HTMLButtonElement>('[data-search-hit]')?.click(); }} />
          {query ? <button type="button" className={styles.iconBtn} onClick={() => setQuery('')} aria-label={t('Clear the search')}><CloseIcon size={16} /></button> : null}
        </div>
        <button type="button" className={styles.cancel} onClick={() => { setQuery(''); onClose(); }}>{t('Cancel')}</button>
      </div>
      <div className={styles.searchBody}>
        {query.trim() ? <SearchResults /> : <p className={styles.searchHint}>{t('Names, personnel numbers, serial numbers, document numbers and every other field, in every company.')}</p>}
      </div>
    </div>
  );
}
