import { useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useSession } from '@/app/providers/SessionProvider';
import { useInactiveFromHr, useScopeLists } from '@/data/hooks';
import { EmptyState, PageHeader, Panel, Segmented } from '@/ui/blocks';
import { DEPARTMENTS_CHART_SHOWN } from '@/app/features';
import { useListFilters } from '@/ui/ListFilters';
import { TabBar } from '@/ui/TabBar';
import { usePersistentState } from '@/lib/usePersistentState';
import { EmployeeList, type EmployeeView } from './EmployeeList';
import { DepartmentsTree } from './DepartmentsTree';
import { InactiveFromHr } from './InactiveFromHrPage';
import { t } from '@/i18n/translate';

const TABS = [
  { key: 'employees', to: '/employees', label: 'Employees' },
  { key: 'departments', to: '/employees?tab=departments', label: 'Departments' },
] as const;

type View = EmployeeView | 'inactive-from-hr';
const OLD_HR_TAB = 'inactive-from-hr';

export function EmployeesPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { canSee } = useSession();
  const tabs = TABS.filter((x) => (x.key === 'departments' ? canSee('employees.departments') : canSee('employees.list', 'employees.inactive')));
  const tab = tabs.find((x) => x.key === params.get('tab')) ?? tabs[0] ?? TABS[0];
  const lists = useScopeLists();
  const marked = useInactiveFromHr();
  const [chosenView, setView] = usePersistentState<View>('employees:view', 'active');
  const views: View[] = [...(canSee('employees.list') ? ['active' as const] : []), ...(canSee('employees.inactive') ? ['inactive' as const, 'inactive-from-hr' as const] : [])];
  const view = views.includes(chosenView) ? chosenView : views[0] ?? 'active';
  const filters = useListFilters('employees');

  useEffect(() => {
    if (params.get('tab') !== OLD_HR_TAB) return;
    setView('inactive-from-hr');
    navigate('/employees', { replace: true });
  }, [params, setView, navigate]);

  return (
    <>
      <PageHeader title={t('Employees')} actions={tab.key === 'employees' && views.length > 1 ? <Segmented label={t('Employees shown')} value={view} onChange={(next) => { setView(next); filters.clear(); }} options={[
        { value: 'active' as const, label: t('Active'), count: lists.employees.length },
        { value: 'inactive' as const, label: t('Inactive'), count: lists.inactive.length },
        { value: 'inactive-from-hr' as const, label: t('Inactive from HR'), count: marked.data?.employees.length },
      ].filter((option) => views.includes(option.value))} /> : null} />
      {tabs.length > 1 ? <TabBar label={t('Employees')} tabs={tabs.map(({ to, label }) => ({ to, label: t(label) }))} active={tab.to} /> : null}
      {tab.key === 'departments' ? (DEPARTMENTS_CHART_SHOWN ? <DepartmentsTree /> : <Panel><EmptyState title={t('Under development')} /></Panel>) : view === 'inactive-from-hr' ? <InactiveFromHr /> : <EmployeeList view={view} filters={filters} />}
    </>
  );
}
