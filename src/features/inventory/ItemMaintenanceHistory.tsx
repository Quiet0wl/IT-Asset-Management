import { useDataSource } from '@/data/DataSourceContext';
import { useItemMaintenance } from '@/data/hooks';
import { Table, TableWrap, tableStyles } from '@/ui/Table';
import { Pill } from '@/ui/Pill';
import { EmptyState, ErrorBlock, Loading, Panel } from '@/ui/blocks';
import { useToast } from '@/ui/Toast';
import { formatDate } from '@/lib/dates';
import { errorMessage } from '@/lib/errors';
import { formatCost } from '@/lib/format';
import { t } from '@/i18n/translate';
import styles from './inventory.module.css';

export function ItemMaintenanceHistory({ itemId }: { itemId: string }) {
  const source = useDataSource();
  const toast = useToast();
  const stays = useItemMaintenance(itemId);
  const none = <span className="muted">—</span>;

  const openQuotation = async (path: string) => {
    const win = window.open('about:blank', '_blank');
    try {
      const url = await source.custody.fileUrl(path);
      if (win) win.location.href = url; else window.location.assign(url);
    } catch (err) {
      win?.close();
      toast.error(errorMessage(err));
    }
  };

  return (
    <Panel title={t('Maintenance history ({count})', { count: stays.data?.length ?? 0 })}>
      {stays.isPending ? <Loading /> : stays.error ? <ErrorBlock message={errorMessage(stays.error)} onRetry={() => void stays.refetch()} /> : !stays.data.length ? <EmptyState title={t('Never in maintenance')} /> : (
        <TableWrap>
          <Table compact>
            <thead><tr><th>{t('Problem')}</th><th>{t('Result')}</th><th>{t('Entered on')}</th><th>{t('Closed on')}</th><th>{t('Repair place')}</th><th>{t('Cost')}</th><th>{t('Quotation')}</th></tr></thead>
            <tbody>{stays.data.map((stay) => (
              <tr key={stay.id}>
                <td className={styles.notes}>{stay.problem}</td>
                <td className={tableStyles.nowrap}>{stay.closedOn ? <Pill tone="muted">{t('Closed')}</Pill>
                  : stay.list === 'damaged' ? <Pill tone="bad">{t('On the Damaged list')}</Pill> : <Pill tone="warn">{t('On the Repairable list')}</Pill>}</td>
                <td className={tableStyles.nowrap}>{formatDate(stay.enteredOn)}</td>
                <td className={tableStyles.nowrap}>{stay.closedOn ? formatDate(stay.closedOn) : none}</td>
                <td>{stay.repairPlace || none}</td>
                <td className={tableStyles.nowrap}>{stay.cost === null ? none : formatCost(stay.cost)}</td>
                <td className={tableStyles.nowrap}>{stay.quotationPath ? <button type="button" className={styles.linkButton} onClick={() => void openQuotation(stay.quotationPath ?? '')}>{t('Open the file')}</button> : none}</td>
              </tr>
            ))}</tbody>
          </Table>
        </TableWrap>
      )}
    </Panel>
  );
}
