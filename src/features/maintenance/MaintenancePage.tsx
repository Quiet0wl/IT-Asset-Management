import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useScope } from '@/app/providers/CompanyProvider';
import { useSession } from '@/app/providers/SessionProvider';
import { useDataSource } from '@/data/DataSourceContext';
import { useMaintenanceCompanies, useScopeLists, useScopeMaintenance } from '@/data/hooks';
import { CompanyTag } from '@/layout/CompanyTag';
import { useAction } from '@/data/useAction';
import type { Item, MaintenanceCase, MaintenanceList } from '@/data/types';
import type { PermissionKey } from '@/lib/permissions';
import { Button } from '@/ui/Button';
import { ConfirmDialog } from '@/ui/ConfirmDialog';
import { Menu, type MenuItem } from '@/ui/Menu';
import { Table, TableWrap, tableStyles } from '@/ui/Table';
import { Pager, usePaging } from '@/ui/Pager';
import { Pill } from '@/ui/Pill';
import { EmptyState, ErrorBlock, Loading, PageHeader, Segmented } from '@/ui/blocks';
import { TabBar } from '@/ui/TabBar';
import { MoreIcon } from '@/ui/icons';
import { useToast } from '@/ui/Toast';
import { formatDate } from '@/lib/dates';
import { daysSince, holderMap } from '@/lib/derive';
import { errorMessage } from '@/lib/errors';
import { formatCost, MAINTENANCE_LIST_LABEL, plural } from '@/lib/format';
import { usePersistentState } from '@/lib/usePersistentState';
import { t } from '@/i18n/translate';
import { tx } from '@/i18n/tx';
import { localValue } from '@/i18n/values';
import { QuotationDialog } from './QuotationDialog';
import { InvoiceDialog } from './InvoiceDialog';
import { MaintenanceCompanies } from './MaintenanceCompanies';
import { SpendingReport } from './SpendingReport';
import styles from './maintenance.module.css';

interface Step {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  done: string;
  work: () => Promise<unknown>;
}

const TABS: { key: string; to: string; label: string; see: PermissionKey }[] = [
  { key: 'devices', to: '/maintenance', label: 'Devices', see: 'maintenance' },
  { key: 'companies', to: '/maintenance?tab=companies', label: 'Maintenance companies', see: 'maintenance.companies' },
  { key: 'spending', to: '/maintenance?tab=spending', label: 'Spending report', see: 'maintenance.spending' },
];

export function MaintenancePage() {
  const [params] = useSearchParams();
  const { canSee } = useSession();
  const tabs = TABS.filter((x) => canSee(x.see));
  const tab = tabs.find((x) => x.key === params.get('tab')) ?? tabs[0];
  const open = tab?.key ?? 'devices';
  const [list, setList] = usePersistentState<MaintenanceList>('maintenance:list', 'repairable');
  const cases = useScopeMaintenance();
  const count = (which: MaintenanceList) => (cases.data ?? []).filter((c) => c.list === which).length;

  return (
    <>
      <PageHeader
        title={t('Maintenance')}
        actions={open === 'devices' ? <Segmented label={t('List')} value={list} onChange={setList} options={[
          { value: 'repairable', label: t(MAINTENANCE_LIST_LABEL.repairable), count: count('repairable') },
          { value: 'damaged', label: t(MAINTENANCE_LIST_LABEL.damaged), count: count('damaged') },
        ]} /> : null}
      />
      {tabs.length > 1 ? <TabBar label={t('Maintenance')} tabs={tabs.map(({ to, label }) => ({ to, label: t(label) }))} active={tab?.to ?? ''} /> : null}
      {open === 'companies' ? <MaintenanceCompanies /> : open === 'spending' ? <SpendingReport /> : <MaintenanceDevices list={list} />}
    </>
  );
}

function MaintenanceDevices({ list }: { list: MaintenanceList }) {
  const { all: allCompanies } = useScope();
  const { canEdit } = useSession();
  const editable = canEdit('maintenance');
  const source = useDataSource();
  const toast = useToast();
  const lists = useScopeLists();
  const cases = useScopeMaintenance();
  const repairers = useMaintenanceCompanies();
  const { run } = useAction();
  const [quoting, setQuoting] = useState<MaintenanceCase | null>(null);
  const [invoicing, setInvoicing] = useState<MaintenanceCase | null>(null);
  const [step, setStep] = useState<Step | null>(null);

  const itemById = useMemo(() => new Map(lists.items.map((it) => [it.id, it])), [lists.items]);
  const repairerById = useMemo(() => new Map((repairers.data ?? []).map((c) => [c.id, c])), [repairers.data]);
  const holders = useMemo(() => holderMap(lists.assignments, lists.employees), [lists.assignments, lists.employees]);
  const all = cases.data ?? [];
  const shown = all.filter((c) => c.list === list);
  const paging = usePaging(shown, 50, `${list}:${allCompanies}`);

  if (lists.isPending || cases.isPending) return <Loading />;
  if (lists.error) return <ErrorBlock message={lists.error} onRetry={lists.refetch} />;
  if (cases.error) return <ErrorBlock message={errorMessage(cases.error)} onRetry={() => void cases.refetch()} />;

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

  const name = (c: MaintenanceCase): string => itemById.get(c.itemId)?.name ?? t('the device');
  const repairer = (c: MaintenanceCase): string => {
    const company = c.maintenanceCompanyId ? repairerById.get(c.maintenanceCompanyId) : undefined;
    return company ? localValue(company.nameEn, company.nameAr) : c.repairPlace;
  };
  const temporaryWith = (c: MaintenanceCase): Item | undefined => { const it = c.temporaryItemId ? itemById.get(c.temporaryItemId) : undefined; return it?.status === 'temporary' ? it : undefined; };

  const cameBack = (c: MaintenanceCase): Step => ({
    title: t('{name} came back', { name: name(c) }), confirmLabel: t('Came back'), done: t('{name} came back: upload its invoice', { name: name(c) }), work: () => source.maintenance.markCameBack(c.id),
    message: t('It stays on hold in maintenance until the repair invoice is uploaded with who paid it.'),
  });
  const toDamaged = (c: MaintenanceCase): Step => {
    const holder = holders.get(c.itemId);
    const temporary = temporaryWith(c);
    return {
      title: t('Move {name} to the Damaged list', { name: name(c) }), confirmLabel: t('Move to Damaged'), danger: true, done: t('{name} is on the Damaged list', { name: name(c) }), work: () => source.maintenance.moveTo(c.id, 'damaged'),
      message: holder
        ? `${t('It will not be repaired. It leaves {holder}.', { holder: holder.name })}${temporary ? ` ${t('The temporary device {name} stays with them as Temporary until you return it to stock or issue an acknowledgement for it.', { name: temporary.name })}` : ''}`
        : t('It will not be repaired. It can still be moved back to Repairable, or back to stock, later.'),
    };
  };
  const toRepairable = (c: MaintenanceCase): Step => ({
    title: t('Move {name} back to Repairable', { name: name(c) }), confirmLabel: t('Move to Repairable'), done: t('{name} is on the Repairable list', { name: name(c) }), work: () => source.maintenance.moveTo(c.id, 'repairable'),
    message: t('It is looked at again as a stock device: when it is repaired it returns to stock.'),
  });
  const toStock = (c: MaintenanceCase): Step => {
    const holder = c.list === 'repairable' ? holders.get(c.itemId) : undefined;
    const temporary = temporaryWith(c);
    return {
      title: t('Put {name} back in stock', { name: name(c) }), confirmLabel: t('Back to stock'), done: t('{name} is back in stock', { name: name(c) }), work: () => source.maintenance.backToStock(c.id),
      message: holder
        ? `${t('It leaves the Repairable list and {holder}, and goes to stock.', { holder: holder.name })}${temporary ? ` ${t('The temporary device {name} stays with them as Temporary until you return it to stock or issue an acknowledgement for it.', { name: temporary.name })}` : ''}`
        : c.list === 'repairable' ? t('It leaves the Repairable list and is in stock again, free to go on an acknowledgement.')
          : t('It leaves the Damaged list and is in stock again, free to go on an acknowledgement.'),
    };
  };
  const approve = (c: MaintenanceCase): Step => ({
    title: t('{name} will be repaired', { name: name(c) }), confirmLabel: t('Will be repaired'), done: t('{name} will be repaired at {place}', { name: name(c), place: repairer(c) }), work: () => source.maintenance.approveRepair(c.id),
    message: c.cost === null
      ? t('The quotation is accepted: it is repaired at {place}.', { place: repairer(c) })
      : t('The quotation is accepted: it is repaired at {place} for {cost}.', { place: repairer(c), cost: formatCost(c.cost) }),
  });
  const returnTemporary = (it: Item): Step => ({
    title: t('Return {name} to stock', { name: it.name }), confirmLabel: t('Return to stock'), done: t('{name} is back in stock', { name: it.name }), work: () => source.maintenance.returnTemporary(it.id),
    message: t('The temporary device leaves {holder} and is in stock again.', { holder: holders.get(it.id)?.name ?? t('the employee') }),
  });

  return (
    <>
      <TableWrap foot={<Pager paging={paging} noun={list === 'repairable' ? t('devices on the Repairable list') : t('devices on the Damaged list')} />}>
        <Table>
          <thead><tr>
            {allCompanies ? <th>{t('Company')}</th> : null}<th>{t('Device')}</th><th>{t('Problem')}</th><th>{list === 'repairable' ? t('Belongs to') : t('Was with')}</th><th>{t('In maintenance')}</th><th>{t('Quotation')}</th>
            {list === 'repairable' ? <th>{t('Stage')}</th> : null}{editable ? <th className={tableStyles.actions} /> : null}
          </tr></thead>
          <tbody>
            {!shown.length ? (
              <tr><td colSpan={(allCompanies ? 1 : 0) + 5 + (list === 'repairable' ? 1 : 0) + (editable ? 1 : 0)}><EmptyState title={list === 'repairable' ? t('Nothing is out for repair') : t('The Damaged list is empty')}>
                {list === 'repairable' ? t('Send a device here with "Move to maintenance" in the Inventory, on its page, or on the page of the employee who holds it.') : t('A device that will not be repaired is moved here from the Repairable list.')}
              </EmptyState></td></tr>
            ) : paging.rows.map((c) => {
              const item = itemById.get(c.itemId);
              const holder = holders.get(c.itemId);
              const temporary = c.temporaryItemId ? itemById.get(c.temporaryItemId) : undefined;
              const days = daysSince(c.enteredOn);
              const quotation: MenuItem = { label: c.quotationPath ? t('Replace the quotation') : t('Upload quotation'), onSelect: () => setQuoting(c) };
              const more: MenuItem[] = list === 'repairable'
                ? [quotation, c.returnedOn ? { label: t('Upload invoice'), onSelect: () => setInvoicing(c) } : { label: t('Came back'), onSelect: () => setStep(cameBack(c)) }, { label: t('Back to stock'), onSelect: () => setStep(toStock(c)), separatorBefore: true }, { label: t('Move to Damaged'), onSelect: () => setStep(toDamaged(c)), danger: true }]
                : [quotation, { label: t('Move to Repairable'), onSelect: () => setStep(toRepairable(c)) }, { label: t('Back to stock'), onSelect: () => setStep(toStock(c)) }];
              return (
                <tr key={c.id}>
                  {allCompanies ? <td><CompanyTag companyId={c.companyId} /></td> : null}
                  <td className={tableStyles.main}>{item ? <Link to={`/items/${item.id}`} className={tableStyles.primaryLink}>{item.name}</Link> : <span className="muted">{t('Item not found')}</span>}<span className={[tableStyles.sub, styles.serial].join(' ')}>{item?.serial ?? t('No serial')}</span></td>
                  <td className={styles.problem}><span className={styles.problemText} title={c.problem}>{c.problem}</span></td>
                  <td className={styles.holder}>{list === 'repairable'
                    ? holder ? <Link to={`/employees/${holder.id}`}>{holder.name}</Link> : <span className="muted">{t('Stock')}</span>
                    : c.employeeId ? <Link to={`/employees/${c.employeeId}`}>{c.employeeName}</Link> : c.employeeName || <span className="muted">{t('Stock')}</span>}
                    {temporary ? <span className={tableStyles.sub}>
                      {tx('Temporary device: {device}', { device: <Link to={`/items/${temporary.id}`}>{temporary.name}</Link> })}{temporary.status === 'temporary' ? '' : ` ${t('(no longer temporary)')}`}
                      {editable && temporary.status === 'temporary' ? <button type="button" className={[styles.linkButton, styles.inlineLink].join(' ')} onClick={() => setStep(returnTemporary(temporary))}>{t('Return it to stock')}</button> : null}
                    </span> : null}</td>
                  <td><span className={styles.days}>{plural(days, 'day')}</span><span className={tableStyles.sub}>{t('since {date}', { date: formatDate(c.enteredOn) })}</span></td>
                  <td className={styles.quotation}>
                    {c.quotationPath ? <span className={styles.costLine}>
                      {c.cost === null ? null : <span className={tableStyles.primary}>{formatCost(c.cost)}</span>}
                      <button type="button" className={styles.linkButton} onClick={() => void openQuotation(c.quotationPath ?? '')}>{t('Open the file')}</button>
                    </span> : <span className="muted">{t('None yet')}</span>}
                    {repairer(c) ? <span className={tableStyles.sub}>{repairer(c)}</span> : null}
                  </td>
                  {list === 'repairable' ? <td>{c.returnedOn ? <Pill tone="warn" title={t('Came back {date}', { date: formatDate(c.returnedOn) })}>{t('Came back: invoice to upload')}</Pill> : c.repairApproved ? <Pill tone="ok">{t('Being repaired')}</Pill> : c.quotationPath ? <Pill tone="warn">{t('Quotation to decide')}</Pill> : <Pill tone="muted">{t('Awaiting quotation')}</Pill>}</td> : null}
                  {editable ? (
                    <td className={[tableStyles.actions, styles.actions].join(' ')}>
                      {list === 'repairable' && !c.quotationPath && !c.returnedOn ? <Button size="sm" variant="primary" onClick={() => setQuoting(c)}>{t('Upload quotation')}</Button> : null}
                      {list === 'repairable' && c.quotationPath && !c.repairApproved && !c.returnedOn ? <>
                        <Button size="sm" variant="primary" onClick={() => setStep(approve(c))}>{t('Will be repaired')}</Button>
                        <Button size="sm" onClick={() => setStep(toDamaged(c))}>{t('Not repaired')}</Button>
                      </> : null}
                      {list === 'repairable' && c.repairApproved && !c.returnedOn ? <Button size="sm" variant="primary" onClick={() => setStep(cameBack(c))}>{t('Came back')}</Button> : null}
                      {list === 'repairable' && c.returnedOn ? <Button size="sm" variant="primary" onClick={() => setInvoicing(c)}>{t('Upload invoice')}</Button> : null}
                      <Menu trigger={(props) => <Button size="sm" icon={<MoreIcon size={15} />} aria-label={t('More actions for {name}', { name: item?.name ?? t('the device') })} {...props} />} items={more} />
                    </td>
                  ) : null}
                </tr>
              );
            })}
          </tbody>
        </Table>
      </TableWrap>

      {quoting ? <QuotationDialog entry={quoting} itemName={name(quoting)} onClose={() => setQuoting(null)} /> : null}
      {invoicing ? <InvoiceDialog entry={invoicing} itemName={name(invoicing)} holderName={holders.get(invoicing.itemId)?.name ?? null} onClose={() => setInvoicing(null)} /> : null}
      <ConfirmDialog open={Boolean(step)} title={step?.title ?? ''} message={step?.message ?? ''} confirmLabel={step?.confirmLabel ?? ''} danger={step?.danger}
        onConfirm={async () => { if (step) await run(step.work, { success: step.done, rethrow: true }); }} onClose={() => setStep(null)} />
    </>
  );
}
