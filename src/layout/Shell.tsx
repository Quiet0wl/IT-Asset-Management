import { useCallback, useEffect, useState } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router';
import { useSession } from '@/app/providers/SessionProvider';
import { useDataSource } from '@/data/DataSourceContext';
import { canOpen, homeOf } from '@/lib/access';
import { t } from '@/i18n/translate';
import { EmptyState } from '@/ui/blocks';
import { NAV } from './nav';
import { useIsPhone, useMediaQuery } from '@/lib/useIsPhone';
import { Rail } from './Rail';
import { MobileShell } from './MobileShell';
import { DemoPanel } from './DemoPanel';
import { SearchProvider } from './SidebarSearch';
import styles from './layout.module.css';

const NARROW_QUERY = '(max-width: 1100px)';
const FOLDED_KEY = 'nukhbawi:menu-folded';

const readFolded = (): boolean => { try { return localStorage.getItem(FOLDED_KEY) === '1'; } catch { return false; } };

export function Shell() {
  const { access, canEdit } = useSession();
  const source = useDataSource();
  const { pathname } = useLocation();
  const phone = useIsPhone();
  const narrow = useMediaQuery(NARROW_QUERY);
  const [folded, setFolded] = useState(readFolded);
  const toggleFolded = useCallback(() => setFolded((was) => {
    try { localStorage.setItem(FOLDED_KEY, was ? '0' : '1'); } catch { }
    return !was;
  }), []);
  const mini = narrow || folded;
  const mayPurge = canEdit('settings.recovery');

  useEffect(() => {
    if (mayPurge) source.trash.purge().catch(() => undefined);
  }, [mayPurge, source]);

  if (!canOpen(access, pathname)) {
    const home = homeOf(access, NAV);
    if (!home) return <main className={styles.content}><EmptyState title={t('There is nothing to show yet.')} /></main>;
    return <Navigate to={home} replace />;
  }

  return (
    <SearchProvider>
      {phone ? <MobileShell /> : (
        <div className={[styles.shell, mini ? styles.shellMini : ''].join(' ')}>
          <Rail mini={mini} onFold={narrow ? null : toggleFolded} />
          <main className={styles.content}>
            <Outlet />
          </main>
        </div>
      )}
      <DemoPanel />
    </SearchProvider>
  );
}
