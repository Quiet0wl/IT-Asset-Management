import { NavLink, useNavigate } from 'react-router';
import { APP_VERSION } from '@/app/version';
import { ACTIVITY_SHOWN } from '@/app/features';
import { useSession } from '@/app/providers/SessionProvider';
import { useTheme } from '@/app/providers/ThemeProvider';
import { useDataSource } from '@/data/DataSourceContext';
import { t } from '@/i18n/translate';
import { localValue } from '@/i18n/values';
import { IconButton } from '@/ui/IconButton';
import { Avatar } from '@/ui/blocks';
import { BackIcon, MoonIcon, SettingsIcon, SignOutIcon, SunIcon } from '@/ui/icons';
import { useToast } from '@/ui/Toast';
import { canOpen } from '@/lib/access';
import { seesCompanies } from '@/lib/permissions';
import { errorMessage } from '@/lib/errors';
import { CompanySwitcher } from './CompanySwitcher';
import { LanguageButton } from './LanguageButton';
import { NAV } from './nav';
import { SearchBox, SearchResults, useSidebarSearch } from './SidebarSearch';
import styles from './layout.module.css';

export function Rail({ mini, onFold }: { mini: boolean; onFold: (() => void) | null }) {
  const { profile, access, signOut } = useSession();
  const { theme, toggle } = useTheme();
  const { active: searching } = useSidebarSearch();
  const source = useDataSource();
  const toast = useToast();
  const navigate = useNavigate();

  const onSignOut = async () => {
    try { await signOut(); } catch (err) { toast.error(errorMessage(err)); }
  };

  return (
    <aside className={[styles.rail, mini ? styles.mini : '', mini && searching ? styles.railWide : ''].join(' ')} aria-label={t('Navigation')}>
      <div className={styles.railTop}>
        {seesCompanies(access.levels) ? <CompanySwitcher /> : null}
        {onFold ? (
          <IconButton label={mini ? t('Open the menu') : t('Fold the menu')} onClick={onFold} aria-expanded={!mini} className={styles.foldButton}>
            <BackIcon />
          </IconButton>
        ) : null}
      </div>
      <nav className={styles.nav}>
        {NAV.filter(({ to }) => canOpen(access, to) && (ACTIVITY_SHOWN || to !== '/activity')).map(({ to, label, icon: Icon, end }) => (
          <NavLink key={to} to={to} end={end} title={t(label)} className={({ isActive }) => [styles.navLink, isActive ? styles.navActive : ''].join(' ')}>
            <Icon /><span>{t(label)}</span>
          </NavLink>
        ))}
      </nav>
      <SearchResults />
      <div className={styles.railFoot}>
        <SearchBox />
        {profile ? (
          <div className={styles.user} title={profile.displayName ? `${profile.displayName}\n${profile.email}` : profile.email}>
            <Avatar name={profile.displayName || profile.email} />
            <span className={styles.userName}>{profile.displayName || profile.email}{profile.position ? <span className={styles.userRole}>{localValue(profile.position)}</span> : null}</span>
            {canOpen(access, '/settings') ? <IconButton label={t('Settings')} onClick={() => navigate('/settings')}><SettingsIcon /></IconButton> : null}
          </div>
        ) : null}
        <div className={styles.railRow}>
          <IconButton label={theme === 'dark' ? t('Switch to light theme') : t('Switch to dark theme')} onClick={toggle}>{theme === 'dark' ? <SunIcon /> : <MoonIcon />}</IconButton>
          <LanguageButton />
          <IconButton label={t('Sign out')} onClick={() => void onSignOut()}><SignOutIcon /></IconButton>
          <span className={styles.version}>{APP_VERSION}</span>
          {source.mode === 'prototype' ? <span className={styles.prototypeTag}>{t('Demo')}</span> : null}
        </div>
      </div>
    </aside>
  );
}
