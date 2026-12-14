import { useMemo } from 'react';
import { useCompany } from '@/app/providers/CompanyProvider';
import { useMaintenanceInvoiced } from '@/data/hooks';
import type { MaintenanceCase } from '@/data/types';
import { Table, TableWrap, tableStyles } from '@/ui/Table';
import { ErrorBlock, Loading } from '@/ui/blocks';
import { errorMessage } from '@/lib/errors';
import { formatCost } from '@/lib/format';
import { num, t } from '@/i18n/translate';
import styles from './maintenance.module.css';

interface Spending { repairs: number; company: number; employees: number }

const add = (sum: Spending, c: MaintenanceCase): Spending => ({
  repairs: sum.repairs + 1,
  company: sum.company + (c.paidBy === 'company' ? c.invoiceCost ?? 0 : 0),
  employees: sum.employees + (c.paidBy === 'employee' ? c.invoiceCost ?? 0 : 0),
});
const NONE: Spending = { repairs: 0, company: 0, employees: 0 };

export function SpendingReport() {
  const { companies } = useCompany();
  const invoiced = useMaintenanceInvoiced(true);

  const rows = useMemo(() => {
    const cases = invoiced.data ?? [];
    return companies.map((company) => ({ company, spending: cases.filter((c) => c.companyId === company.id).reduce(add, NONE) }));
  }, [companies, invoiced.data]);
  const group = useMemo(() => (invoiced.data ?? []).reduce(add, NONE), [invoiced.data]);

  if (invoiced.isPending) return <Loading />;
  if (invoiced.error) return <ErrorBlock message={errorMessage(invoiced.error)} onRetry={() => void invoiced.refetch()} />;

  const money = (value: number) => (value ? formatCost(value) : <span className="muted">—</span>);

  return (
    <TableWrap cards={false}>
      <Table>
        <thead><tr>
          <th>{t('Company')}</th>
          <th className={tableStyles.num}>{t('Repairs')}</th>
          <th className={tableStyles.num}>{t('Paid by the company')}</th>
          <th className={tableStyles.num}>{t('Paid by employees')}</th>
          <th className={tableStyles.num}>{t('Total')}</th>
        </tr></thead>
        <tbody>
          {rows.map(({ company, spending }) => (
            <tr key={company.id}>
              <td><span className={styles.company}><span className={styles.swatch} style={{ background: company.color }} />{company.name}</span></td>
              <td className={tableStyles.num}>{spending.repairs ? num(spending.repairs) : <span className="muted">—</span>}</td>
              <td className={tableStyles.num}>{money(spending.company)}</td>
              <td className={tableStyles.num}>{money(spending.employees)}</td>
              <td className={[tableStyles.num, tableStyles.primary].join(' ')}>{money(spending.company + spending.employees)}</td>
            </tr>
          ))}
          <tr className={styles.totalRow}>
            <td className={tableStyles.primary}>{t('All companies')}</td>
            <td className={[tableStyles.num, tableStyles.primary].join(' ')}>{num(group.repairs)}</td>
            <td className={[tableStyles.num, tableStyles.primary].join(' ')}>{formatCost(group.company)}</td>
            <td className={[tableStyles.num, tableStyles.primary].join(' ')}>{formatCost(group.employees)}</td>
            <td className={[tableStyles.num, tableStyles.primary].join(' ')}>{formatCost(group.company + group.employees)}</td>
          </tr>
        </tbody>
      </Table>
    </TableWrap>
  );
}
