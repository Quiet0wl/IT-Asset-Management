import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useIsPhone } from '@/lib/useIsPhone';
import { useScope } from '@/app/providers/CompanyProvider';
import { useSession } from '@/app/providers/SessionProvider';
import { useDataSource } from '@/data/DataSourceContext';
import { useAction } from '@/data/useAction';
import { useEmployeesOfEveryCompany, useScopeLists } from '@/data/hooks';
import type { Employee, SyncSkipped } from '@/data/types';
import { Button } from '@/ui/Button';
import { ConfirmDialog } from '@/ui/ConfirmDialog';
import { SearchInput } from '@/ui/Input';
import { ColumnHead, FilterChips, type ListFiltersApi } from '@/ui/ListFilters';
import { Pager, usePaging } from '@/ui/Pager';
import { Table, TableWrap, tableStyles } from '@/ui/Table';
import { EmptyState, ErrorBlock, Loading, Stat, Stats, Toolbar, toolbarSearchClass } from '@/ui/blocks';
import { ContactLinks } from '@/ui/ContactLinks';
import { CloseIcon, DownloadIcon, MoreIcon, PlusIcon, SyncIcon, UploadIcon, WarningIcon } from '@/ui/icons';
import { IconButton } from '@/ui/IconButton';
import { Menu, type MenuItem } from '@/ui/Menu';
import { Modal } from '@/ui/Modal';
import { Pill } from '@/ui/Pill';
import { useToast } from '@/ui/Toast';
import { CompanyTag, companyName } from '@/layout/CompanyTag';
import { syncSummary } from '@/features/activity/describe';
import { heldCountMap, isPendingDocument } from '@/lib/derive';
import { applyFilters, sortRows, type FilterColumn } from '@/lib/list-filters';
import { personnelOrder } from '@/lib/personnel';
import { employeeSearchText } from '@/lib/search';
import { exportRows } from '@/lib/excel';
import { formatDate } from '@/lib/dates';
import { errorMessage } from '@/lib/errors';
import { num, t } from '@/i18n/translate';
import { localValue } from '@/i18n/values';
import { EmployeeFormDialog } from './EmployeeFormDialog';
import { ManagerLink } from './ManagerLink';
import { positionKey, shownPosition } from './position';
import styles from './employees.module.css';

export type EmployeeView = 'active' | 'inactive';

const CHOOSE_COMPANY = 'Choose a company in the menu first: the employee is added to that company.';

export function EmployeeList({ view, filters }: { view: EmployeeView; filters: ListFiltersApi }) {
  const { all, company, companies, name: scopeName } = useScope();
  const { isAdmin, canSee, canEdit } = useSession();
  const contact = canSee('employee.contact');
  const nationalIds = canSee('employee.national_id');
  const mayAdd = canEdit('employees.list');
  const navigate = useNavigate();
  const toast = useToast();
  const lists = useScopeLists();
  const source = useDataSource();
  const sync = useAction();
  const [adding, setAdding] = useState(false);
  const [syncAsked, setSyncAsked] = useState<'all' | 'company' | null>(null);
  const [syncing, setSyncing] = useState<'all' | 'company' | null>(null);
  const [syncFailure, setSyncFailure] = useState<string | null>(null);
  const [skipped, setSkipped] = useState<SyncSkipped[]>([]);
  const inactive = view === 'inactive';
  const people = inactive ? lists.inactive : lists.employees;
  const everyone = useEmployeesOfEveryCompany();
  const companyOf = useMemo(() => (e: Employee) => companyName(companies, e.companyId), [companies]);

  const held = useMemo(() => heldCountMap(lists.assignments), [lists.assignments]);
  const positions = useMemo(() => new Map(people.map((e) => [positionKey(e), shownPosition(e)])), [people]);
  const col = useMemo(() => ({
    company: { key: 'company', label: t('Company'), value: companyOf } as FilterColumn<Employee>,
    position: { key: 'position', label: t('Position'), value: positionKey, shown: (value) => positions.get(value) ?? localValue(value) } as FilterColumn<Employee>,
    department: { key: 'department', label: t('Department'), value: (e: Employee) => e.department, shown: (value) => localValue(value) } as FilterColumn<Employee>,
    manager: { key: 'manager', label: t('Manager'), value: (e: Employee) => e.managerName } as FilterColumn<Employee>,
    held: { key: 'held', label: t('Items held'), value: (e: Employee) => String(held.get(e.id) ?? 0) } as FilterColumn<Employee>,
  }), [held, companyOf, positions]);
  const columns = useMemo(() => (all ? Object.values(col) : Object.values(col).filter((c) => c.key !== 'company')), [col, all]);
  const rows = useMemo(() => {
    const matching = applyFilters(people, columns, filters.state, filters.search, employeeSearchText);
    return sortRows(matching, filters.sort ?? { key: 'number', dir: 'asc' }, {
      company: companyOf, number: (e) => personnelOrder(e.employeeNumber), name: (e) => e.name, position: shownPosition, department: (e) => localValue(e.department),
      manager: (e) => e.managerName, held: (e) => held.get(e.id) ?? 0, left: (e) => e.leftOn ?? '',
    });
  }, [people, columns, filters.state, filters.search, filters.sort, held, companyOf]);
  const paging = usePaging(rows, 50, `${view}:${all}:${filters.search}:${JSON.stringify(filters.state)}`);

  const holding = lists.employees.filter((e) => (held.get(e.id) ?? 0) > 0).length;
  const awaiting = new Set(lists.custody.filter((f) => isPendingDocument(f) && f.employeeId).map((f) => f.employeeId)).size;
  const columnCount = (all ? 1 : 0) + (contact ? 8 : 6);

  const exportList = async () => {
    try {
      await exportRows(rows.map((e) => ({
        ...(all ? { Company: companyOf(e) } : {}),
        'Personnel number': e.employeeNumber, Name: e.name, Position: e.position, Department: e.department, Manager: e.managerName, ...(contact ? { Email: e.email, Phone: e.phone } : {}),
        ...(nationalIds ? { 'National ID': e.nationalId } : {}), 'Joined on': e.joinedOn, 'Items held': held.get(e.id) ?? 0,
      })), 'Employees', `${scopeName} employees ${new Date().toISOString().slice(0, 10)}.xlsx`);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const syncNow = async (only?: string) => {
    setSyncFailure(null);
    try {
      const result = await sync.run(() => source.dynamics.sync(only), { rethrow: true });
      if (result) {
        const summary = syncSummary({ ...result, in_trash: result.inTrash });
        toast.show(only ? t('Synced {company} from Dynamics: {summary}', { company: only, summary }) : t('Synced from Dynamics: {summary}', { summary }));
        setSkipped(result.skipped);
      }
    } catch (err) {
      setSyncFailure(errorMessage(err));
    }
  };

  const value = (text: string) => text || <span className="muted">{t('Not set')}</span>;

  const phone = useIsPhone();
  const canSync = isAdmin;
  const actions: MenuItem[] = [
    ...(canSync ? [{ label: t('Sync now'), onSelect: () => setSyncAsked('all'), disabled: sync.busy }] : []),
    ...(canSync && !all ? [{ label: t('Sync {company}', { company: company.name }), onSelect: () => setSyncAsked('company'), disabled: sync.busy }] : []),
    { label: t('Export'), onSelect: () => void exportList(), disabled: !rows.length },
    ...(isAdmin ? [{ label: t('Import'), onSelect: () => navigate('/settings/import?kind=employees'), disabled: all, title: all ? t(CHOOSE_COMPANY) : undefined }] : []),
    ...(mayAdd ? [{ label: t('Add employee'), onSelect: () => setAdding(true), disabled: all, title: all ? t(CHOOSE_COMPANY) : undefined }] : []),
  ];

  return (
    <>
      {inactive ? null : <Stats>
        <Stat value={lists.employees.length} label={all ? t('Employees of all companies') : t('Employees of {company}', { company: company.name })} tone="main" />
        <Stat value={holding} label={t('Holding items')} />
        {awaiting ? <Stat value={awaiting} label={t('Waiting for a signed copy')} tone="warn" /> : null}
      </Stats>}
      <Toolbar end={phone ? undefined : <>
        {canSync ? <Button icon={<SyncIcon size={16} />} onClick={() => setSyncAsked('all')} loading={syncing === 'all'} disabled={sync.busy} title={t('Reads the employees of every company from Dynamics 365 now')}>{t('Sync now')}</Button> : null}
        {canSync && !all ? <Button icon={<SyncIcon size={16} />} onClick={() => setSyncAsked('company')} loading={syncing === 'company'} disabled={sync.busy} title={t('Reads the employees of {company} from Dynamics 365 now; the other companies are left as they are', { company: company.name })}>{t('Sync {company}', { company: company.name })}</Button> : null}
        <Button icon={<DownloadIcon size={16} />} onClick={() => void exportList()} disabled={!rows.length}>{t('Export')}</Button>
        {isAdmin ? (all
          ? <Button icon={<UploadIcon size={16} />} disabled title={t(CHOOSE_COMPANY)}>{t('Import')}</Button>
          : <Link to="/settings/import?kind=employees"><Button icon={<UploadIcon size={16} />}>{t('Import')}</Button></Link>) : null}
        {mayAdd ? <Button variant="primary" icon={<PlusIcon size={16} />} onClick={() => setAdding(true)} disabled={all} title={all ? t(CHOOSE_COMPANY) : undefined}>{t('Add employee')}</Button> : null}
      </>}>
        <SearchInput className={toolbarSearchClass} placeholder={t('Search every field: name, number, email, phone, ID, position, manager…')} value={filters.search} onChange={(e) => filters.setSearch(e.target.value)} aria-label={t('Search employees')} />
        {phone ? <Menu trigger={(props) => <Button icon={<MoreIcon size={16} />} aria-label={t('Actions')} loading={sync.busy} {...props} />} items={actions} /> : null}
      </Toolbar>
      {syncFailure ? <div className={styles.syncFailure} role="alert">
        <WarningIcon size={18} />
        <p><b>{t('The sync from Dynamics failed. Nothing was changed.')}</b> {syncFailure}</p>
        <IconButton label={t('Close the message')} onClick={() => setSyncFailure(null)}><CloseIcon size={15} /></IconButton>
      </div> : null}
      <FilterChips columns={columns} filters={filters} />

      {lists.isPending ? <Loading /> : lists.error ? <ErrorBlock message={lists.error} onRetry={lists.refetch} /> : (
        <TableWrap foot={<Pager paging={paging} noun={inactive ? t('inactive employees') : t('employees')} />}>
          <Table>
            <thead><tr>
              {all ? <ColumnHead label={t('Company')} sortKey="company" filters={filters} rows={people} columns={[col.company]} /> : null}
              <ColumnHead label={t('Personnel number')} sortKey="number" filters={filters} />
              <ColumnHead label={t('Employee')} sortKey="name" filters={filters} className={tableStyles.main} />
              <ColumnHead label={t('Position')} sortKey="position" filters={filters} rows={people} columns={[col.position]} />
              <ColumnHead label={t('Department')} sortKey="department" filters={filters} rows={people} columns={[col.department]} />
              <ColumnHead label={t('Manager')} sortKey="manager" filters={filters} rows={people} columns={[col.manager]} />
              {contact ? <>
                <th className={tableStyles.hideSm}>{t('Email')}</th>
                <th className={tableStyles.hideSm}>{t('Phone')}</th>
              </> : null}
              {inactive
                ? <ColumnHead label={t('Inactive from')} sortKey="left" filters={filters} />
                : <ColumnHead label={t('Items held')} sortKey="held" filters={filters} rows={people} columns={[col.held]} className={tableStyles.num} />}
            </tr></thead>
            <tbody>
              {!rows.length ? <tr><td colSpan={columnCount}><EmptyState title={people.length ? t('Nothing matches') : inactive ? t('No inactive employees') : t('No employees yet')}>{people.length ? t('Clear the search or the filters.') : inactive ? t('An employee made inactive is listed here.') : mayAdd ? t('Add an employee or import a list.') : null}</EmptyState></td></tr>
                : paging.rows.map((e) => (
                  <tr key={e.id} className={tableStyles.clickable} onClick={() => navigate(`/employees/${e.id}`)}>
                    {all ? <td><CompanyTag companyId={e.companyId} /></td> : null}
                    <td className={[styles.number, tableStyles.nowrap, tableStyles.cardTop].join(' ')}>{e.employeeNumber || <span className="muted">{t('Not set')}</span>}</td>
                    <td><Link to={`/employees/${e.id}`} className={tableStyles.primaryLink} onClick={(ev) => ev.stopPropagation()}>{e.name}</Link>{e.hrInactive ? <> <Pill tone="warn" title={t('HR no longer shows them as employed. Decide on the Inactive from HR tab.')}>{t('Inactive from HR')}</Pill></> : null}</td>
                    <td className={tableStyles.bare}>{value(shownPosition(e))}</td>
                    <td className={tableStyles.hideSm}>{value(localValue(e.department))}</td>
                    <td className={[tableStyles.nowrap, tableStyles.hideSm].join(' ')} onClick={(ev) => ev.stopPropagation()}>{e.managerName ? <ManagerLink employee={e} employees={everyone.employees} /> : value('')}</td>
                    {contact ? <>
                    <td className={tableStyles.hideSm} onClick={(ev) => ev.stopPropagation()}>{e.email ? <span className={styles.contact}><ContactLinks email={e.email} phone="" /></span> : <span className="muted">{t('None')}</span>}</td>
                    <td className={[tableStyles.hideSm, tableStyles.nowrap].join(' ')} onClick={(ev) => ev.stopPropagation()}>{e.phone ? <span className={styles.contact}><ContactLinks email="" phone={e.phone} /></span> : <span className="muted">{t('None')}</span>}</td>
                    </> : null}
                    {inactive ? <td className={tableStyles.nowrap}>{formatDate(e.leftOn)}</td> : <td className={tableStyles.num}>{num(held.get(e.id) ?? 0)}</td>}
                  </tr>
                ))}
            </tbody>
          </Table>
        </TableWrap>
      )}
      <ConfirmDialog
        open={Boolean(syncAsked)}
        title={syncAsked === 'company' ? t('Sync the employees of {company} from Dynamics', { company: company.name }) : t('Sync the employees from Dynamics')}
        message={`${t('New employees are added, and the details of the others are updated as Dynamics gives them. Employees Dynamics no longer shows as employed get the Inactive from HR mark; no one is made inactive or removed.')}${syncAsked === 'company' ? ` ${t('Only {company} is synced: the other companies are left as they are.', { company: company.name })}` : ''}`}
        confirmLabel={syncAsked === 'company' ? t('Sync {company}', { company: company.name }) : t('Sync now')}
        onConfirm={async () => { const which = syncAsked; setSyncAsked(null); setSyncing(which); try { await syncNow(which === 'company' ? company.name : undefined); } finally { setSyncing(null); } }}
        onClose={() => setSyncAsked(null)}
      />
      {adding ? <EmployeeFormDialog companyId={company.id} onClose={() => setAdding(false)} onSaved={(e) => navigate(`/employees/${e.id}`)} /> : null}
      {skipped.length ? <SkippedDialog skipped={skipped} onClose={() => setSkipped([])} /> : null}
    </>
  );
}

function SkippedDialog({ skipped, onClose }: { skipped: SyncSkipped[]; onClose: () => void }) {
  const value = (text: string) => text || <span className="muted">{t('Not set')}</span>;
  return (
    <Modal
      open
      title={t('Not added from Dynamics ({count})', { count: skipped.length })}
      subtitle={t('The sync read these employees from Dynamics and did not add them.')}
      onClose={onClose}
      width={860}
      footer={<Button variant="primary" onClick={onClose}>{t('Close')}</Button>}
    >
      <TableWrap>
        <Table compact>
          <thead><tr><th>{t('Name')}</th><th>{t('Personnel number')}</th><th>{t('Company')}</th><th>{t('Reason')}</th></tr></thead>
          <tbody>{skipped.map((s, i) => (
            <tr key={i}>
              <td className={tableStyles.primary}>{value(s.name)}</td>
              <td className={[styles.number, tableStyles.nowrap].join(' ')}>{value(s.employeeNumber)}</td>
              <td>{value(s.company)}</td>
              <td>{t(s.reason)}</td>
            </tr>
          ))}</tbody>
        </Table>
      </TableWrap>
    </Modal>
  );
}
