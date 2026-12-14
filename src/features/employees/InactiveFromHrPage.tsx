import { useState } from 'react';
import { Link } from 'react-router';
import { useCompany } from '@/app/providers/CompanyProvider';
import { useSession } from '@/app/providers/SessionProvider';
import { useDataSource } from '@/data/DataSourceContext';
import { useEmployeeDocuments, useEmployeesOfEveryCompany, useInactiveFromHr } from '@/data/hooks';
import { useAction } from '@/data/useAction';
import type { Employee, HrInactiveList, Item } from '@/data/types';
import { Button } from '@/ui/Button';
import { ConfirmDialog } from '@/ui/ConfirmDialog';
import { ItemStatusPill, Pill } from '@/ui/Pill';
import { Table, TableWrap, tableStyles } from '@/ui/Table';
import { Pager, usePaging } from '@/ui/Pager';
import { ContactLinks } from '@/ui/ContactLinks';
import { DefinitionList, EmptyState, ErrorBlock, Loading, Panel, PanelBody } from '@/ui/blocks';
import { isPendingDocument } from '@/lib/derive';
import { formatDate } from '@/lib/dates';
import { KIND_LABEL } from '@/lib/format';
import { DeactivateDialog } from './DeactivateDialog';
import { ManagerLink } from './ManagerLink';
import { shownPosition } from './position';
import { BilingualText } from '@/ui/BilingualText';
import { t } from '@/i18n/translate';
import styles from './InactiveFromHrPage.module.css';

type Choice = { kind: 'approve' | 'keep'; employee: Employee; held: Item[] } | null;

export function InactiveFromHr() {
  const query = useInactiveFromHr();
  const everyone = useEmployeesOfEveryCompany();
  const [choice, setChoice] = useState<Choice>(null);
  const paging = usePaging(query.data?.employees ?? [], 20);

  return (
    <>
      {query.isPending ? <Loading /> : query.error ? <ErrorBlock message={(query.error as Error).message} onRetry={() => void query.refetch()} /> : !query.data.employees.length ? (
        <Panel><EmptyState title={t('No one is marked')}>{t('A sync from Dynamics marks an active employee whom HR no longer shows as employed. They are listed here until someone decides.')}</EmptyState></Panel>
      ) : (
        <div className={styles.list}>
          {paging.rows.map((e) => <Marked key={e.id} employee={e} list={query.data} everyone={everyone.employees} onChoose={setChoice} />)}
          <div className={styles.pager}><Pager paging={paging} noun={t('employees marked')} /></div>
        </div>
      )}
      {choice?.kind === 'approve' ? <ApproveDialog employee={choice.employee} held={choice.held} onClose={() => setChoice(null)} /> : null}
      {choice?.kind === 'keep' ? <KeepDialog employee={choice.employee} onClose={() => setChoice(null)} /> : null}
    </>
  );
}

function Marked({ employee, list, everyone, onChoose }: { employee: Employee; list: HrInactiveList; everyone: Employee[]; onChoose: (c: Choice) => void }) {
  const { canSee, canEdit } = useSession();
  const { companies } = useCompany();
  const holdings = list.holdings.filter((h) => h.employeeId === employee.id);
  const held = holdings.map((h) => h.item);
  const value = (v: string) => v || <span className="muted">{t('Not set')}</span>;

  return (
    <Panel
      title={<span className={styles.head}>
        <Link to={`/employees/${employee.id}`}>{employee.name}</Link>
        <Pill tone="warn">{employee.hrInactiveOn ? t('Employment ended {date}', { date: formatDate(employee.hrInactiveOn) }) : t('No longer in Dynamics')}</Pill>
      </span>}
      actions={canEdit('employees.inactive') ? <>
        <Button size="sm" onClick={() => onChoose({ kind: 'keep', employee, held })}>{t('Keep active')}</Button>
        <Button size="sm" variant="danger" onClick={() => onChoose({ kind: 'approve', employee, held })}>{t('Approve inactive')}</Button>
      </> : null}
    >
      <div className={styles.body}>
        <PanelBody>
          <DefinitionList>
            <dt>{t('Personnel number')}</dt><dd>{value(employee.employeeNumber)}</dd>
            <dt>{t('Company')}</dt><dd>{companies.find((c) => c.id === employee.companyId)?.name ?? value('')}</dd>
            <dt>{t('Position')}</dt><dd>{value(shownPosition(employee))}</dd>
            <dt>{t('Department')}</dt><dd>{employee.department ? <BilingualText text={employee.department} /> : value('')}</dd>
            <dt>{t('Department number')}</dt><dd>{value(employee.departmentNumber)}</dd>
            <dt>{t('Job')}</dt><dd>{value(employee.job)}</dd>
            <dt>{t('Manager')}</dt><dd>{employee.managerName ? <ManagerLink employee={employee} employees={everyone} /> : value('')}</dd>
            {canSee('employee.contact') ? <>
              <dt>{t('Email')}</dt><dd>{employee.email ? <ContactLinks email={employee.email} phone="" /> : value('')}</dd>
              <dt>{t('Phone')}</dt><dd>{employee.phone ? <ContactLinks email="" phone={employee.phone} /> : value('')}</dd>
            </> : null}
            {canSee('employee.national_id') ? <><dt>{t('National ID')}</dt><dd>{value(employee.nationalId)}</dd></> : null}
            <dt>{t('Joined')}</dt><dd>{employee.joinedOn ? formatDate(employee.joinedOn) : value('')}</dd>
          </DefinitionList>
        </PanelBody>
        <div className={styles.items}>
          {!holdings.length ? <EmptyState title={t('Holds nothing')} /> : (
            <TableWrap>
              <Table compact>
                <thead><tr><th>{t('Item ({count})', { count: holdings.length })}</th><th>{t('Kind')}</th><th>{t('State')}</th><th>{t('Since')}</th></tr></thead>
                <tbody>{holdings.map(({ item, since }) => (
                  <tr key={item.id}>
                    <td><Link to={`/items/${item.id}`} className={tableStyles.primaryLink}>{item.name}</Link>{item.serial ? <span className={tableStyles.sub}>{item.serial}</span> : null}</td>
                    <td>{t(KIND_LABEL[item.kind])}</td>
                    <td><ItemStatusPill status={item.status} /></td>
                    <td className={tableStyles.nowrap}>{formatDate(since)}</td>
                  </tr>
                ))}</tbody>
              </Table>
            </TableWrap>
          )}
        </div>
      </div>
    </Panel>
  );
}

function ApproveDialog({ employee, held, onClose }: { employee: Employee; held: Item[]; onClose: () => void }) {
  const documents = useEmployeeDocuments(employee.companyId, employee.id);
  if (documents.isPending) return null;
  return <DeactivateDialog employee={employee} held={held} pending={(documents.data ?? []).filter(isPendingDocument)} mode="approve" onClose={onClose} />;
}

function KeepDialog({ employee, onClose }: { employee: Employee; onClose: () => void }) {
  const source = useDataSource();
  const { run } = useAction();
  return (
    <ConfirmDialog
      open
      title={t('Keep {name} active', { name: employee.name })}
      message={t('The Inactive from HR mark is removed and nothing else changes. A sync does not mark them again until Dynamics shows them employed and then not employed again.')}
      confirmLabel={t('Keep active')}
      onConfirm={async () => { await run(() => source.employees.keepActive(employee.id), { success: t('{name} stays active', { name: employee.name }), rethrow: true }); }}
      onClose={onClose}
    />
  );
}
