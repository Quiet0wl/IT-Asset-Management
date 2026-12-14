import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CompanyTag } from '@/layout/CompanyTag';
import { useDataSource } from '@/data/DataSourceContext';
import { keys } from '@/data/keys';
import { useAction } from '@/data/useAction';
import type { CompanyDocumentKind, TrashEntry, TrashKind } from '@/data/types';
import { KIND_LABEL as COMPANY_DOCUMENT_LABEL } from '@/features/files/match';
import { t } from '@/i18n/translate';
import { Button } from '@/ui/Button';
import { ConfirmDialog } from '@/ui/ConfirmDialog';
import { Pager, usePaging } from '@/ui/Pager';
import { Table, TableWrap, tableStyles } from '@/ui/Table';
import { EmptyState, ErrorBlock, Loading } from '@/ui/blocks';
import { formatDateTime } from '@/lib/dates';
import { plural } from '@/lib/format';

const KIND_LABEL: Record<TrashKind, string> = { employee: 'Employee', item: 'Item', supplier: 'Supplier', user: 'User', document: 'Document', company_document: 'Company document' };
const TRASH_DAYS = 30;
const DAY = 86_400_000;

const daysLeft = (entry: TrashEntry): number => Math.max(0, Math.ceil(TRASH_DAYS - (Date.now() - Date.parse(entry.deletedAt)) / DAY));
const recordName = (entry: TrashEntry): string => (entry.kind === 'company_document' ? t(COMPANY_DOCUMENT_LABEL[entry.label as CompanyDocumentKind] ?? entry.label) : entry.label);

export function TrashPage() {
  const source = useDataSource();
  const queryClient = useQueryClient();
  const trash = useQuery({ queryKey: keys.trash, queryFn: () => source.trash.list() });
  const { run, busy } = useAction();
  const entries = trash.data ?? [];
  const paging = usePaging(entries, 50);
  const [restoring, setRestoring] = useState<TrashEntry | null>(null);

  const restore = async (entry: TrashEntry) => {
    await run(async () => {
      await source.trash.restore(entry.kind, entry.id);
      if (entry.kind === 'company_document') await queryClient.invalidateQueries({ queryKey: keys.companyDocuments });
    }, { success: entry.kind === 'document' ? t('{record} restored as a cancelled document', { record: recordName(entry) }) : t('{record} restored', { record: recordName(entry) }), rethrow: true });
  };

  return (
    <>
      {trash.isPending ? <Loading /> : trash.error ? <ErrorBlock message={(trash.error as Error).message} onRetry={() => void trash.refetch()} /> : (
        <TableWrap foot={<>{entries.length ? <Pager paging={paging} noun={t('records in Recovery')} /> : null}<span>{entries.length ? t('Each is removed for good {days} days after it was deleted.', { days: TRASH_DAYS }) : t('Deleted records stay here for {days} days.', { days: TRASH_DAYS })}</span></>}>
          <Table>
            <thead><tr><th>{t('Record')}</th><th>{t('Kind')}</th><th>{t('Company')}</th><th>{t('Deleted')}</th><th>{t('Removed for good in')}</th><th className={tableStyles.actions} /></tr></thead>
            <tbody>
              {!entries.length ? <tr><td colSpan={6}><EmptyState title={t('Recovery is empty')}>{t('Anything deleted in the site can be restored from here within {days} days.', { days: TRASH_DAYS })}</EmptyState></td></tr>
                : paging.rows.map((entry) => (
                  <tr key={`${entry.kind}-${entry.id}`}>
                    <td><span className={tableStyles.primary}>{recordName(entry)}</span>{entry.detail ? <span className={tableStyles.sub}>{entry.detail}</span> : null}</td>
                    <td>{t(KIND_LABEL[entry.kind])}</td>
                    <td>{entry.companyId ? <CompanyTag companyId={entry.companyId} /> : <span className="muted">—</span>}</td>
                    <td className={tableStyles.nowrap}>{formatDateTime(entry.deletedAt)}</td>
                    <td className={tableStyles.nowrap}>{plural(daysLeft(entry), 'day')}</td>
                    <td className={tableStyles.actions}><Button size="sm" variant="primary" onClick={() => setRestoring(entry)} disabled={busy}>{t('Restore')}</Button></td>
                  </tr>
                ))}
            </tbody>
          </Table>
        </TableWrap>
      )}
      <ConfirmDialog open={Boolean(restoring)} title={restoring ? t('Restore {record}', { record: recordName(restoring) }) : ''}
        message={restoring?.kind === 'document' ? t('It leaves Recovery and is back among the documents as a cancelled document: it does not take effect again.') : t('It leaves Recovery and is back where it was, as it was when it was deleted.')} confirmLabel={t('Restore')}
        onConfirm={async () => { if (restoring) await restore(restoring); }} onClose={() => setRestoring(null)} />
    </>
  );
}
