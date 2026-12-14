import { Navigate, Outlet, useLocation } from 'react-router';
import { useSession } from '@/app/providers/SessionProvider';
import { t } from '@/i18n/translate';
import { canOpen, SETTINGS_TABS } from '@/lib/access';
import { PageHeader } from '@/ui/blocks';
import { TabBar } from '@/ui/TabBar';

export function SettingsPage() {
  const { access } = useSession();
  const { pathname } = useLocation();
  const tabs = SETTINGS_TABS.filter((tab) => canOpen(access, tab.to)).map((tab) => ({ to: tab.to, label: t(tab.label) }));
  if (pathname === '/settings' && tabs[0]) return <Navigate to={tabs[0].to} replace />;
  return (
    <>
      <PageHeader title={t('Settings')} />
      <TabBar label={t('Settings sections')} tabs={tabs} active={tabs.find((tab) => pathname.startsWith(tab.to))?.to ?? ''} />
      <Outlet />
    </>
  );
}
