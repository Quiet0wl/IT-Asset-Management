import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useActiveCompany, useCompany, useOpenRecord } from '@/app/providers/CompanyProvider';
import { useSession } from '@/app/providers/SessionProvider';
import { useDataSource } from '@/data/DataSourceContext';
import { useCompanyLists, useEmployee, useEmployeeAssignments, useEmployeeDocuments, useEmployeesOfEveryCompany, useItemsByIds } from '@/data/hooks';
import { useAction } from '@/data/useAction';
import type { CustodyForm, Item } from '@/data/types';
import { Button } from '@/ui/Button';
import { ConfirmDialog } from '@/ui/ConfirmDialog';
import { IconButton } from '@/ui/IconButton';
import { Menu } from '@/ui/Menu';
import { Table, TableWrap, tableStyles } from '@/ui/Table';
import { ConditionPill, EmployeeStatusDot, ItemStatusPill, Pill, RatingPill } from '@/ui/Pill';
import { DefinitionList, EmptyState, ErrorBlock, Loading, PageHeader, Panel, PanelBody } from '@/ui/blocks';
import { ContactLinks } from '@/ui/ContactLinks';
import { ManagerLink } from './ManagerLink';
import { BilingualText } from '@/ui/BilingualText';
import { MaintenanceIcon, MoreIcon, UploadIcon } from '@/ui/icons';
import { clearanceBlocker, employeeBlockers, isPendingDocument, isTransferAcknowledgement, itemActionBlocker, itemsHeldBy, openAssignments, pendingBlocker } from '@/lib/derive';
import { formatDate } from '@/lib/dates';
import { documentLabel, documentRef, DOCUMENT_KIND_LABEL, KIND_LABEL, RETURN_REASON_LABEL } from '@/lib/format';
import { newestBestFirst } from '@/lib/rating';
import { EmployeeFormDialog } from './EmployeeFormDialog';
import { DeactivateDialog } from './DeactivateDialog';
import { shownPosition } from './position';
import { NewCustodyDialog } from '@/features/custody/NewCustodyDialog';
import { ClearanceDialog } from '@/features/custody/ClearanceDialog';
import { TakeBackDialog } from '@/features/custody/TakeBackDialog';
import { TransferDialog } from '@/features/custody/TransferDialog';
import { CompanyTransferDialog } from '@/features/custody/CompanyTransferDialog';
import { UploadSignedDialog } from '@/features/custody/UploadSignedDialog';
import { DocumentStatus } from '@/features/custody/DocumentStatus';
import { CancelDocumentDialog } from '@/features/custody/CancelDocumentDialog';
import { RecordActivity } from '@/features/activity/RecordActivity';
import { MoveToMaintenanceDialog } from '@/features/maintenance/MoveToMaintenanceDialog';
import { t } from '@/i18n/translate';
import { itemType } from '@/i18n/values';
import styles from './employees.module.css';

type Dialog =
  | { kind: 'edit' } | { kind: 'inactive' } | { kind: 'delete' } | { kind: 'reactivate' } | { kind: 'clearance' } | { kind: 'company' }
  | { kind: 'custody' } | { kind: 'takeBack'; itemIds?: string[] } | { kind: 'transfer'; item: Item }
  | { kind: 'sign'; form: CustodyForm } | { kind: 'cancel'; form: CustodyForm } | { kind: 'maintenance'; item: Item } | { kind: 'temporary'; item: Item } | null;

export function EmployeeDetailPage() {
  const { id = '' } = useParams();
  const company = useActiveCompany();
  const { companies, followCompany } = useCompany();
  const { canSee, canEdit } = useSession();
  const actions = canEdit('employee.actions');
  const source = useDataSource();
  const navigate = useNavigate();
  const lists = useCompanyLists(company.id);
  const documents = useEmployeeDocuments(company.id, id);
  const listed = lists.employees.find((e) => e.id === id);
  const single = useEmployee(listed ? null : id);
  const everyone = useEmployeesOfEveryCompany();
  const assignments = useEmployeeAssignments(id);
  const history = useMemo(() => [...(assignments.data ?? [])].sort((a, b) => (b.returnedOn ?? '9999').localeCompare(a.returnedOn ?? '9999') || b.assignedOn.localeCompare(a.assignedOn)), [assignments.data]);
  const historyItems = useItemsByIds(useMemo(() => [...new Set(history.map((a) => a.itemId))].sort(), [history]));
  const historyItem = useMemo(() => new Map((historyItems.data ?? []).map((it) => [it.id, it])), [historyItems.data]);
  const { run } = useAction();
  const [dialog, setDialog] = useState<Dialog>(null);

  const elsewhere = single.data && single.data.companyId !== company.id ? single.data.companyId : null;
  useEffect(() => { if (elsewhere) followCompany(elsewhere); }, [elsewhere, followCompany]);
  const employee = listed ?? (single.data && single.data.companyId === company.id ? single.data : undefined);
  useOpenRecord('employee', employee?.companyId);

  const held = useMemo(() => itemsHeldBy(id, lists.assignments, [...lists.items, ...lists.incoming]).sort(newestBestFirst), [id, lists.assignments, lists.items, lists.incoming]);
  const assigned = held.filter((it) => it.status === 'assigned');
  const takeable = held.filter((it) => it.status === 'assigned' || it.status === 'on_hold');
  const stock = useMemo(() => lists.items.filter((it) => it.status === 'in_stock'), [lists.items]);
  const open = useMemo(() => new Map(openAssignments(lists.assignments).map((a) => [a.itemId, a])), [lists.assignments]);
  const forms = documents.data ?? [];
  const numberOf = useMemo(() => { const m = new Map([...lists.custody, ...forms].map((f) => [f.id, f.number])); return (fid: string) => m.get(fid); }, [lists.custody, forms]);
  const pending = forms.filter(isPendingDocument);
  const blockers = employeeBlockers(id, held, forms);
  const blocker = clearanceBlocker(blockers);
  const ackBlocker = pendingBlocker(blockers);
  const temporary = held.filter((it) => it.status === 'temporary');

  if (lists.isPending || documents.isPending || (!listed && single.isPending)) return <Loading />;
  if (lists.error) return <ErrorBlock message={lists.error} onRetry={lists.refetch} />;
  if (documents.error) return <ErrorBlock message={(documents.error as Error).message} onRetry={() => void documents.refetch()} />;
  if (!employee) return elsewhere ? <Loading /> : <EmptyState title={t('Employee not found')}><Link to="/employees">{t('Back to employees')}</Link></EmptyState>;

  const active = employee.status === 'active';
  const before = history.filter((a) => a.returnedOn || !active);
  const historyError = assignments.error ?? historyItems.error;
  const clearanceReason = blocker ?? (held.length ? null : t('Holds nothing: no clearance is needed.'));
  const companyReason = blocker ?? (assigned.length ? null : t('No assigned items to move.'));
  const candidates = lists.employees.filter((e) => e.id !== id);
  const signBlocker = (f: CustodyForm): string | undefined => {
    if (!isTransferAcknowledgement(f) || !f.linkedFormId) return undefined;
    const linked = forms.find((x) => x.id === f.linkedFormId) ?? lists.custody.find((x) => x.id === f.linkedFormId);
    return linked && linked.status !== 'signed' ? t('Upload the signed return form first.') : undefined;
  };
  const value = (text: string) => text || <span className="muted">{t('Not set')}</span>;

  return (
    <>
      <PageHeader
        crumb={{ to: '/employees', label: t('Employees') }}
        title={<span className={styles.headRow}>{employee.name}{active ? null : <EmployeeStatusDot status={employee.status} />}{employee.hrInactive ? <Pill tone="warn" title={t('HR no longer shows them as employed. Decide on the Inactive from HR tab of the Employees page.')}>{t('Inactive from HR')}</Pill> : null}</span>}
        actions={actions ? <>
          {active ? <>
            <Button variant="accent" onClick={() => setDialog({ kind: 'custody' })} disabled={Boolean(ackBlocker)} title={ackBlocker ?? undefined}>{t('New asset acknowledgement')}</Button>
            <Button onClick={() => setDialog({ kind: 'takeBack' })} disabled={!takeable.length} title={takeable.length ? t('Take items back to stock with no return form') : t('Holds nothing that can be taken back.')}>{t('Take back')}</Button>
          </> : <Button variant="accent" onClick={() => setDialog({ kind: 'reactivate' })}>{t('Make active again')}</Button>}
          <Button onClick={() => setDialog({ kind: 'edit' })}>{t('Edit')}</Button>
          <Menu
            trigger={(props) => <Button icon={<MoreIcon size={16} />} aria-label={t('More actions')} {...props} />}
            items={[
              ...(active ? [
                { label: t('Create a clearance form'), onSelect: () => setDialog({ kind: 'clearance' }), disabled: Boolean(clearanceReason), title: clearanceReason ?? undefined },
                { label: t('Transfer to another company'), onSelect: () => setDialog({ kind: 'company' }), disabled: Boolean(companyReason) || companies.length < 2, title: companyReason ?? undefined },
                { label: t('Make inactive'), onSelect: () => setDialog({ kind: 'inactive' }), danger: true, separatorBefore: true, title: t('Everything they hold goes to stock and they leave every list.') },
              ] : []),
              { label: t('Delete employee'), onSelect: () => setDialog({ kind: 'delete' }), danger: true, separatorBefore: !active, title: t('Everything they hold goes to stock. They can be restored from Recovery for 30 days.') },
            ]}
          />
        </> : null}
      />

      <div className={styles.top}>
        <Panel title={t('Profile')}>
          <PanelBody>
            <DefinitionList>
              {canSee('employee.basic') ? <>
                <dt>{t('Personnel number')}</dt><dd>{value(employee.employeeNumber)}</dd>
                <dt>{t('Position')}</dt><dd>{value(shownPosition(employee))}</dd>
                <dt>{t('Department')}</dt><dd>{employee.department ? <BilingualText text={employee.department} /> : value('')}</dd>
                <dt>{t('Department number')}</dt><dd>{value(employee.departmentNumber)}</dd>
                <dt>{t('Job')}</dt><dd>{value(employee.job)}</dd>
                <dt>{t('Manager')}</dt><dd>{employee.managerName ? <ManagerLink employee={employee} employees={everyone.employees} /> : value('')}</dd>
              </> : null}
              {canSee('employee.contact') ? <>
                <dt>{t('Email')}</dt><dd>{employee.email ? <ContactLinks email={employee.email} phone="" /> : value('')}</dd>
                <dt>{t('Phone')}</dt><dd>{employee.phone ? <ContactLinks email="" phone={employee.phone} /> : value('')}</dd>
              </> : null}
              {canSee('employee.national_id') ? <><dt>{t('National ID')}</dt><dd>{value(employee.nationalId)}</dd></> : null}
              {canSee('employee.basic') ? <><dt>{t('Joined')}</dt><dd>{employee.joinedOn ? formatDate(employee.joinedOn) : value('')}</dd></> : null}
              {active ? null : <><dt>{t('Inactive from')}</dt><dd>{formatDate(employee.leftOn)}</dd></>}
              <dt>{t('Company')}</dt><dd>{company.name}</dd>
            </DefinitionList>
          </PanelBody>
        </Panel>

        {canSee('employee.documents') ? <Panel title={t('Documents ({count})', { count: forms.length })}>
          {!forms.length ? <EmptyState title={t('No documents')} /> : (
            <TableWrap>
              <Table compact>
                <thead><tr><th>{t('Number')}</th><th>{t('Kind')}</th><th>{t('Status')}</th>{canEdit('employee.documents') ? <th className={tableStyles.actions} /> : null}</tr></thead>
                <tbody>{forms.map((f) => {
                  const other = f.companyId !== company.id ? companies.find((c) => c.id === f.companyId) : undefined;
                  const reason = signBlocker(f);
                  return (
                    <tr key={f.id} className={tableStyles.clickable} onClick={() => navigate(`/acknowledgements/${f.id}`)}>
                      <td className={tableStyles.nowrap}><Link to={`/acknowledgements/${f.id}`} className={tableStyles.primaryLink} onClick={(e) => e.stopPropagation()}>{f.number}</Link><span className={tableStyles.sub}>{formatDate(f.issuedOn)}{other ? `, ${other.name}` : ''}</span></td>
                      <td>{t(DOCUMENT_KIND_LABEL[f.kind])}</td>
                      <td><DocumentStatus form={f} lines={lists.custodyItems} numberOf={numberOf} /></td>
                      {canEdit('employee.documents') ? (
                        <td className={tableStyles.actions} onClick={(e) => e.stopPropagation()}>
                          {isPendingDocument(f) ? <>
                            <Button size="sm" icon={<UploadIcon size={14} />} onClick={() => setDialog({ kind: 'sign', form: f })} disabled={Boolean(reason)} title={reason}>{t('Upload signed copy')}</Button>
                            <Button size="sm" variant="ghost" onClick={() => setDialog({ kind: 'cancel', form: f })}>{t('Cancel')}</Button>
                          </> : null}
                        </td>
                      ) : null}
                    </tr>
                  );
                })}</tbody>
              </Table>
            </TableWrap>
          )}
        </Panel> : null}
      </div>

      <div className={styles.stack}>
        {canSee('employee.items') ? <>
        <Panel
          title={t('Items held ({count})', { count: held.length })}
        >
          {!held.length ? <EmptyState title={t('Holds nothing right now')} /> : (
            <TableWrap>
              <Table compact>
                <thead><tr><th>{t('Item')}</th><th>{t('Serial')}</th><th>{t('State')}</th><th>{t('Condition')}</th><th>{t('Rating')}</th><th>{t('Since')}</th><th>{t('Document')}</th>{actions && active ? <th className={tableStyles.actions} /> : null}</tr></thead>
                <tbody>{held.map((it) => {
                  const a = open.get(it.id);
                  const reason = itemActionBlocker(it, blockers.companyTransfer);
                  return (
                    <tr key={it.id} className={tableStyles.clickable} onClick={() => navigate(`/items/${it.id}`)}>
                      <td><Link to={`/items/${it.id}`} className={tableStyles.primaryLink} onClick={(e) => e.stopPropagation()}>{it.name}</Link><span className={tableStyles.sub}>{t(KIND_LABEL[it.kind])}{it.brand ? `, ${it.brand}` : ''}</span></td>
                      <td className={['mono-serial', tableStyles.nowrap].join(' ')}>{it.serial ?? <span className="muted">{t('None')}</span>}</td>
                      <td className={tableStyles.nowrap}><ItemStatusPill status={it.status} /></td>
                      <td><ConditionPill condition={it.condition} /></td>
                      <td><RatingPill rating={it.rating} /></td>
                      <td className={tableStyles.nowrap}>{formatDate(a?.assignedOn)}</td>
                      <td className={tableStyles.nowrap}>
                        {a?.custodyFormId ? <Link to={`/acknowledgements/${a.custodyFormId}`} onClick={(e) => e.stopPropagation()}>{t(documentRef(numberOf(a.custodyFormId) ?? 'Open'))}</Link> : <span className="muted">—</span>}
                      </td>
                      {actions && active ? (
                        <td className={tableStyles.actions} onClick={(e) => e.stopPropagation()}>
                          {it.status === 'temporary'
                            ? <Button size="sm" onClick={() => setDialog({ kind: 'temporary', item: it })} title={t('The temporary device leaves the employee and returns to stock')}>{t('Back to stock')}</Button>
                            : <>
                              <Button size="sm" onClick={() => setDialog({ kind: 'takeBack', itemIds: [it.id] })} disabled={!takeable.includes(it)} title={takeable.includes(it) ? t('Take it back to stock with no return form') : reason ?? undefined}>{t('Take back')}</Button>
                              <Button size="sm" onClick={() => setDialog({ kind: 'transfer', item: it })} disabled={Boolean(reason) || !candidates.length} title={reason ?? (candidates.length ? t('Move it to another employee') : t('No other employee in this company'))}>{t('Transfer')}</Button>
                              {it.status === 'assigned' ? <IconButton label={t('Move to maintenance')} onClick={() => setDialog({ kind: 'maintenance', item: it })}><MaintenanceIcon size={15} /></IconButton> : null}
                            </>}
                        </td>
                      ) : null}
                    </tr>
                  );
                })}</tbody>
              </Table>
            </TableWrap>
          )}
        </Panel>
        <Panel title={t('Held before ({count})', { count: before.length })}>
          {assignments.isPending || historyItems.isLoading ? <Loading /> : historyError ? <ErrorBlock message={(historyError as Error).message} onRetry={() => { void assignments.refetch(); void historyItems.refetch(); }} /> : !before.length ? <EmptyState title={t('Held nothing before')} /> : (
            <TableWrap>
              <Table compact>
                <thead><tr><th>{t('Item')}</th><th>{t('Serial')}</th><th>{t('From')}</th><th>{t('To')}</th><th>{t('Document')}</th></tr></thead>
                <tbody>{before.map((a) => {
                  const it = historyItem.get(a.itemId);
                  const f = a.custodyFormId ? forms.find((x) => x.id === a.custodyFormId) : undefined;
                  return (
                    <tr key={a.id}>
                      <td>{it ? <><Link to={`/items/${it.id}`} className={tableStyles.primaryLink}>{it.name}</Link>{it.category ? <span className={tableStyles.sub}>{itemType(it.category)}</span> : null}</> : <span className="muted">{t('Deleted item')}</span>}</td>
                      <td className={['mono-serial', tableStyles.nowrap].join(' ')}>{it?.serial ?? <span className="muted">{it ? t('None') : '—'}</span>}</td>
                      <td className={tableStyles.nowrap}>{formatDate(a.assignedOn)}</td>
                      <td>{a.returnedOn ? <>{formatDate(a.returnedOn)}<span className={tableStyles.sub}>{a.returnReason ? t(RETURN_REASON_LABEL[a.returnReason]) : ''}</span></> : <span className={tableStyles.primary}>{t('Still held')}</span>}</td>
                      <td className={tableStyles.nowrap}>{f ? <Link to={`/acknowledgements/${f.id}`}>{documentLabel(f)}</Link> : <span className="muted">—</span>}</td>
                    </tr>
                  );
                })}</tbody>
              </Table>
            </TableWrap>
          )}
        </Panel>
        </> : null}
        {canSee('activity') ? <RecordActivity filter={{ employeeId: id }} /> : null}
      </div>

      {dialog?.kind === 'edit' ? <EmployeeFormDialog companyId={company.id} employee={employee} onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === 'inactive' || dialog?.kind === 'delete' ? <DeactivateDialog employee={employee} held={held} pending={pending} mode={dialog.kind} onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === 'custody' ? <NewCustodyDialog employee={employee} stock={[...temporary, ...stock]} onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === 'takeBack' ? <TakeBackDialog holderName={employee.name} employee={active && !blockers.companyTransfer ? employee : undefined} items={takeable} preselected={dialog.itemIds} onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === 'maintenance' ? <MoveToMaintenanceDialog item={dialog.item} holderName={employee.name} stock={stock} onClose={() => setDialog(null)} /> : null}
      <ConfirmDialog
        open={dialog?.kind === 'temporary'}
        title={dialog?.kind === 'temporary' ? t('Return {item} to stock', { item: dialog.item.name }) : ''}
        message={t('The temporary device leaves {name} and is in stock again.', { name: employee.name })}
        confirmLabel={t('Return to stock')}
        onConfirm={async () => { if (dialog?.kind === 'temporary') await run(() => source.maintenance.returnTemporary(dialog.item.id), { success: t('{item} is back in stock', { item: dialog.item.name }), rethrow: true }); }}
        onClose={() => setDialog(null)}
      />
      {dialog?.kind === 'clearance' ? <ClearanceDialog employee={employee} assigned={assigned} onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === 'transfer' ? <TransferDialog items={[dialog.item]} holder={employee} candidates={candidates} onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === 'company' ? <CompanyTransferDialog employee={employee} assigned={assigned} companies={companies} onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === 'sign' ? <UploadSignedDialog form={dialog.form} onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === 'cancel' ? (
        <CancelDocumentDialog form={dialog.form} assignments={lists.assignments} items={[...lists.items, ...lists.incoming]} employees={lists.employees} onClose={() => setDialog(null)} />
      ) : null}
      <ConfirmDialog
        open={dialog?.kind === 'reactivate'}
        title={t('Make {name} active again', { name: employee.name })}
        message={t('They are back in the lists. Nothing is assigned to them again by itself.')}
        confirmLabel={t('Make active')}
        onConfirm={async () => { await run(() => source.employees.reactivate(employee.id), { success: t('{name} is active again', { name: employee.name }), rethrow: true }); }}
        onClose={() => setDialog(null)}
      />
    </>
  );
}
