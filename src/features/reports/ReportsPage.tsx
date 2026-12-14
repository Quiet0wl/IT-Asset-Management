import { useMemo } from 'react';
import { useQueries } from '@tanstack/react-query';
import { useActiveCompany, useCompany } from '@/app/providers/CompanyProvider';
import { useSession } from '@/app/providers/SessionProvider';
import { useDataSource } from '@/data/DataSourceContext';
import { useItemsWithoutCompany, useSuppliers, useUnpaidStock } from '@/data/hooks';
import { keys } from '@/data/keys';
import { ErrorBlock, Loading, PageHeader, Segmented } from '@/ui/blocks';
import { errorMessage } from '@/lib/errors';
import { usePersistentState } from '@/lib/usePersistentState';
import { t } from '@/i18n/translate';
import { ReportTable } from './ReportTable';
import { EMPLOYEE_COLUMNS, STOCK_COLUMNS, employeeRows, stockRows, type CompanyData } from './rows';

type Report = 'stock' | 'employees';

export function ReportsPage() {
  const active = useActiveCompany();
  const { companies, all } = useCompany();
  const source = useDataSource();
  const { canSee } = useSession();
  const reports: Report[] = [...(canSee('reports.stock') ? ['stock' as const] : []), ...(canSee('reports.employees') ? ['employees' as const] : [])];
  const [chosenReport, setReport] = usePersistentState<Report>('reports:report', 'stock');
  const report = reports.includes(chosenReport) ? chosenReport : reports[0] ?? 'stock';

  const chosen = useMemo(() => (all ? companies : [active]), [all, companies, active]);
  const loaded = useQueries({
    queries: chosen.map((company) => ({
      queryKey: [...keys.company(company.id), 'report'],
      queryFn: async (): Promise<CompanyData> => {
        const [employees, items, incoming, assignments, forms, lines] = await Promise.all([
          source.employees.list(company.id), source.items.list(company.id), source.items.listIncoming(company.id), source.assignments.list(company.id), source.custody.list(company.id),
          source.custody.listItems(company.id),
        ]);
        return { company, employees, items, incoming, assignments, forms, lines };
      },
    })),
    combine: (results) => ({
      data: results.flatMap((r) => (r.data ? [r.data] : [])),
      pending: results.some((r) => r.isPending),
      error: results.find((r) => r.error)?.error ?? null,
      refetch: () => { results.forEach((r) => { void r.refetch(); }); },
    }),
  });
  const unowned = useItemsWithoutCompany();
  const unpaid = useUnpaidStock();
  const suppliers = useSuppliers();
  const pending = loaded.pending || suppliers.isPending || (all && (unowned.isPending || unpaid.isPending));
  const failed = loaded.error ?? suppliers.error ?? (all ? unowned.error ?? unpaid.error : null);
  const data = loaded.data;
  const stock = useMemo(
    () => stockRows(data, all ? unpaid.data ?? [] : [], all ? unowned.data ?? [] : [], suppliers.data ?? []),
    [data, all, unpaid.data, unowned.data, suppliers.data],
  );
  const people = useMemo(() => employeeRows(data), [data]);
  const scopeName = all ? 'All companies' : active.name;
  const stockColumns = useMemo(() => (all ? STOCK_COLUMNS : STOCK_COLUMNS.filter((c) => c.key !== 'company')), [all]);
  const employeeColumns = useMemo(() => (all ? EMPLOYEE_COLUMNS : EMPLOYEE_COLUMNS.filter((c) => c.key !== 'company')), [all]);

  return (
    <>
      <PageHeader
        title={t('Reports')}
        actions={reports.length > 1 ? <Segmented label={t('Report')} value={report} onChange={setReport} options={[{ value: 'stock' as const, label: t('Stock report') }, { value: 'employees' as const, label: t('Employees report') }]} /> : null}
      />
      {pending ? <Loading /> : failed ? <ErrorBlock message={errorMessage(failed)} onRetry={() => { loaded.refetch(); void unowned.refetch(); void unpaid.refetch(); void suppliers.refetch(); }} />
        : report === 'stock'
          ? <ReportTable key={`stock-${all}`} title="Stock report" heading={t('Stock report')} noun="item" nouns={t('items')} columns={stockColumns} rows={stock} scope={scopeName} />
          : <ReportTable key={`employees-${all}`} title="Employees report" heading={t('Employees report')} noun="row" nouns={t('rows')} columns={employeeColumns} rows={people} scope={scopeName} />}
    </>
  );
}
