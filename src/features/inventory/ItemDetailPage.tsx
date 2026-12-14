import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useActiveCompany, useCompany, useOpenRecord } from '@/app/providers/CompanyProvider';
import { useSession } from '@/app/providers/SessionProvider';
import { useDataSource } from '@/data/DataSourceContext';
import { useCompanyLists, useItem, useItemAssignments, useItNotes, useSuppliers } from '@/data/hooks';
import { useAction } from '@/data/useAction';
import { Button } from '@/ui/Button';
import { ConfirmDialog } from '@/ui/ConfirmDialog';
import { Menu } from '@/ui/Menu';
import { Table, TableWrap, tableStyles } from '@/ui/Table';
import { ConditionPill, ItemStatusPill, Pill, RatingPill } from '@/ui/Pill';
import { DefinitionList, EmptyState, ErrorBlock, Loading, PageHeader, Panel, PanelBody } from '@/ui/blocks';
import { MoreIcon, PrintIcon } from '@/ui/icons';
import { formatDate } from '@/lib/dates';
import { cameFromUnpaidStock, employeeBlockers, inUnpaidStock, typesInUse, isAcknowledgementKind, isCompanyTransfer, isImportedDocument, isPendingDocument, itemActionBlocker, itemsHeldBy, UNPAID_STOCK } from '@/lib/derive';
import { CONDITION_LABEL, DOCUMENT_KIND_LABEL, documentRef, FROM_IMPORT, ITEM_STATUS_HINT, KIND_LABEL, LINE_STATUS_LABEL, LINK_SOURCE_LABEL, RETURN_REASON_LABEL } from '@/lib/format';
import { itemUrl, qrSvg } from '@/lib/qr';
import { t } from '@/i18n/translate';
import { colour, itemType, localValue } from '@/i18n/values';
import { ItemFormDialog } from './ItemFormDialog';
import { SetCompanyDialog } from './SetCompanyDialog';
import { ItNoteCell } from './ItNoteCell';
import { ItemMaintenanceHistory } from './ItemMaintenanceHistory';
import { AssignItemDialog } from '@/features/custody/AssignItemDialog';
import { TakeBackDialog } from '@/features/custody/TakeBackDialog';
import { TransferDialog } from '@/features/custody/TransferDialog';
import { DocumentStatus } from '@/features/custody/DocumentStatus';
import { RecordActivity } from '@/features/activity/RecordActivity';
import { MoveToMaintenanceDialog } from '@/features/maintenance/MoveToMaintenanceDialog';
import styles from './inventory.module.css';

type Dialog = 'edit' | 'assign' | 'transfer' | 'takeBack' | 'retire' | 'unretire' | 'kind' | 'delete' | 'company' | 'unpaid' | 'maintenance' | null;

export function ItemDetailPage() {
  const { id = '' } = useParams();
  const company = useActiveCompany();
  const { companies, followCompany } = useCompany();
  const { canSee, canEdit } = useSession();
  const seesDetails = canSee('item.details');
  const seesHolders = canSee('item.holders');
  const seesDocuments = canSee('item.documents');
  const actions = canEdit('item.actions');
  const source = useDataSource();
  const navigate = useNavigate();
  const lists = useCompanyLists(company.id);
  const { run } = useAction();
  const [dialog, setDialog] = useState<Dialog>(null);
  const [qr, setQr] = useState('');

  const listed = lists.items.find((it) => it.id === id);
  const lookup = useItem(id, !lists.isPending && !listed);
  const elsewhere = listed ? null : lookup.data?.companyId ?? null;
  const item = listed ?? (lookup.data && !lookup.data.companyId ? lookup.data : undefined);
  useOpenRecord('item', item ? item.companyId : undefined);
  const own = useItemAssignments([id], Boolean(item) && !listed);
  const suppliers = useSuppliers();
  const itNotes = useItNotes(canSee('item.it_notes'));
  const history = useMemo(() => (listed ? lists.assignments : own.data ?? []).filter((a) => a.itemId === id).sort((a, b) => b.assignedOn.localeCompare(a.assignedOn)), [listed, lists.assignments, own.data, id]);
  const open = history.find((a) => a.returnedOn === null);
  const employeeById = useMemo(() => new Map(lists.employees.map((e) => [e.id, e])), [lists.employees]);
  const formById = useMemo(() => new Map(lists.custody.map((f) => [f.id, f])), [lists.custody]);
  const numberOf = (fid: string) => formById.get(fid)?.number;
  const formsOfItem = useMemo(() => lists.custodyItems.filter((c) => c.itemId === id), [lists.custodyItems, id]);

  useEffect(() => { if (elsewhere) followCompany(elsewhere); }, [elsewhere, followCompany]);

  useEffect(() => {
    let active = true;
    qrSvg(itemUrl(id)).then((svg) => { if (active) setQr(svg); }).catch(() => { if (active) setQr(''); });
    return () => { active = false; };
  }, [id]);

  if (lists.isPending || (!listed && lookup.isPending) || elsewhere) return <Loading />;
  if (lists.error) return <ErrorBlock message={lists.error} onRetry={lists.refetch} />;
  if (!item) return <EmptyState title={t('Item not found')}><Link to="/inventory">{t('Back to inventory')}</Link></EmptyState>;

  const holder = open?.employeeId ? employeeById.get(open.employeeId) : undefined;
  const retired = item.status === 'retired';
  const companyTransfer = holder ? employeeBlockers(holder.id, itemsHeldBy(holder.id, lists.assignments, lists.items), lists.custody).companyTransfer : null;
  const transferReason = itemActionBlocker(item, companyTransfer);
  const candidates = holder ? lists.employees.filter((e) => e.id !== holder.id) : [];
  const takeable = Boolean(open) && (item.status === 'assigned' || item.status === 'on_hold');
  const locked = item.status !== 'in_stock' && item.status !== 'retired';
  const lockedReason = locked ? t('{hint} Take it back to stock first.', { hint: t(ITEM_STATUS_HINT[item.status]) }) : undefined;
  const unpaid = inUnpaidStock(item);
  const supplierRow = unpaid ? suppliers.data?.find((s) => s.id === item.supplierId) : undefined;
  const supplier = supplierRow ? localValue(supplierRow.name) : '';
  const backToUnpaid = cameFromUnpaidStock(item);
  const inMaintenance = item.status === 'maintenance' || item.status === 'damaged';
  const canRepair = Boolean(item.companyId) && (item.status === 'in_stock' || item.status === 'assigned');
  const isDevice = item.kind === 'device';
  const added = formatDate(item.createdAt);
  const assignable = Boolean(item.companyId || item.supplierId);
  const repairReason = canRepair ? undefined : t('Only an item in stock or assigned to an employee goes to maintenance.');
  const unpaidReason = item.status === 'in_stock' ? undefined : t('Only an item in stock can go back to Unpaid stock.');

  return (
    <>
      <PageHeader
        crumb={{ to: item.kind === 'device' ? '/inventory' : '/inventory?kind=accessory', label: t('Inventory') }}
        title={<span className={styles.headRow}>{item.name}{item.serial ? <span className={styles.headSerial}>{item.serial}</span> : null}<ItemStatusPill status={item.status} /></span>}
        actions={<>
          {actions ? <>
            {item.status === 'in_stock' ? <>
              <Button variant="primary" onClick={() => setDialog('assign')} disabled={!assignable}>{t('Assign to employee')}</Button>
              {assignable ? null : <span className={styles.reason}>{t('Give it a company first.')}</span>}
            </> : null}
            {takeable ? <Button onClick={() => setDialog('takeBack')} title={t('Take it back to stock with no return form')}>{t('Take back')}</Button> : null}
            {holder && item.status !== 'retired' ? <Button variant="primary" onClick={() => setDialog('transfer')} disabled={Boolean(transferReason) || !candidates.length} title={transferReason ?? (candidates.length ? t('Move it to another employee') : t('No other employee in this company'))}>{t('Transfer')}</Button> : null}
            <Button onClick={() => setDialog('edit')}>{t('Edit')}</Button>
            <Menu
              trigger={(props) => <Button icon={<MoreIcon size={16} />} aria-label={t('More actions')} {...props} />}
              items={[
                ...(canEdit('item.details') ? [{ label: isDevice ? t('Make accessory') : t('Make device'), onSelect: () => setDialog('kind') }] : []),
                retired
                  ? { label: t('Put back in stock'), onSelect: () => setDialog('unretire') }
                  : { label: t('Retire item'), onSelect: () => setDialog('retire'), disabled: locked, title: lockedReason },
                { label: t('Move to maintenance'), onSelect: () => setDialog('maintenance'), disabled: !canRepair, title: repairReason },
                ...(backToUnpaid ? [{ label: t('Move back to Unpaid stock'), onSelect: () => setDialog('unpaid'), disabled: Boolean(unpaidReason), title: unpaidReason }] : []),
                { label: t('Delete item'), onSelect: () => setDialog('delete'), danger: true, disabled: locked, title: lockedReason, separatorBefore: true },
              ]}
            />
          </> : null}
        </>}
      />

      <div className={styles.strip}>
        <div><small>{t('State')}</small><ItemStatusPill status={item.status} />{inMaintenance ? <> <Link to="/maintenance">{t('Open Maintenance')}</Link></> : null}</div>
        {seesDetails ? <>
          <div><small>{t('Condition')}</small><ConditionPill condition={item.condition} /></div>
          <div><small>{t('Rating')}</small>{item.rating ? <RatingPill rating={item.rating} /> : <span className="muted">{t('None')}</span>}</div>
        </> : null}
        {open && seesHolders ? <>
          <div><small>{t('Holder')}</small>{holder ? <Link to={`/employees/${holder.id}`}>{holder.name}</Link> : <span>{open.employeeName}</span>}</div>
          <div><small>{t('Since')}</small>{formatDate(open.assignedOn)}</div>
        </> : null}
      </div>

      <div className={styles.grid}>
        <div className={styles.stack}>
          <Panel title={t('Details')}>
            <PanelBody>
              <DefinitionList>
                {seesDetails ? <>
                  <dt>{t('Kind')}</dt><dd>{t(KIND_LABEL[item.kind])}</dd>
                  <dt>{t('Type')}</dt><dd>{itemType(item.category) || <span className="muted">{t('Not set')}</span>}</dd>
                  <dt>{t('Brand')}</dt><dd>{item.brand || <span className="muted">{t('Not set')}</span>}</dd>
                  {item.model && item.model !== item.name ? <><dt>{t('Model')}</dt><dd>{item.model}</dd></> : null}
                  <dt>{t('Serial')}</dt><dd className="mono-serial">{item.serial || <span className="muted">{t('None recorded')}</span>}</dd>
                  <dt>{t('Specification')}</dt><dd>{item.specs || <span className="muted">{t('Not set')}</span>}</dd>
                  <dt>{t('Colour')}</dt><dd>{item.color ? colour(item.color) : <span className="muted">{t('Not set')}</span>}</dd>
                </> : null}
                {canSee('item.notes') ? <><dt>{t('Notes')}</dt><dd className={styles.notes}>{item.notes || <span className="muted">{t('None')}</span>}</dd></> : null}
                {canSee('item.it_notes') ? <><dt>{t('IT notes')}</dt><dd><ItNoteCell full itemId={item.id} itemName={item.name} note={itNotes.data?.[item.id] ?? ''} editable={canEdit('item.it_notes')} /></dd></> : null}
                <dt>{t('Added')}</dt><dd>{item.source === 'intake' ? t('{date}, from an uploaded acknowledgement', { date: added }) : item.source === 'import' ? t('{date}, by import', { date: added }) : added}</dd>
                <dt>{t('Company')}</dt><dd>{item.companyId ? company.name : unpaid ? <Pill tone="accent">{t(UNPAID_STOCK)}</Pill> : <><Pill tone="warn">{t('No company')}</Pill>{actions ? <> <Button size="sm" onClick={() => setDialog('company')}>{t('Set company')}</Button></> : null}</>}</dd>
                {unpaid ? <><dt>{t('Supplier')}</dt><dd>{supplier ? (canSee('settings.suppliers') ? <Link to="/settings/suppliers">{supplier}</Link> : supplier) : <span className="muted">{t('Loading')}</span>}</dd></> : null}
              </DefinitionList>
            </PanelBody>
          </Panel>
        </div>
        {actions || seesDocuments ? <div className={styles.stack}>
          {actions ? <Panel title={t('Label')}>
            <PanelBody>
              <div className={styles.labelCard} dir="ltr">
                {qr ? <div dangerouslySetInnerHTML={{ __html: qr }} /> : <div style={{ width: 88, height: 88 }} />}
                <div><div className={styles.labelCo}>{item.companyId ? `${company.name} IT` : 'IT'}</div><div className={styles.labelName}>{item.name}</div><div className={styles.labelSerial}>{item.serial ?? 'No serial'}</div></div>
              </div>
              <div className={styles.labelRow}><Link to={`/items/${item.id}/label`}><Button size="sm" icon={<PrintIcon size={15} />}>{t('Print label')}</Button></Link><p>{t('Scanning the code opens this page on a phone.')}</p></div>
            </PanelBody>
          </Panel> : null}
          {seesDocuments ? <Panel title={t('Documents ({count})', { count: formsOfItem.length })}>
            {!formsOfItem.length ? <EmptyState title={t('Not on any document')} /> : (
              <TableWrap>
              <Table compact>
                <thead><tr><th>{t('Number')}</th><th>{t('Employee')}</th><th>{t('Status')}</th><th className={tableStyles.hideSm}>{t('Link')}</th></tr></thead>
                <tbody>{formsOfItem.map((c) => {
                  const f = formById.get(c.custodyFormId);
                  if (!f) return null;
                  const live = c.lineStatus === 'live' && (isAcknowledgementKind(f.kind) ? t(LINE_STATUS_LABEL.live) : t('Pending'));
                  return (
                    <tr key={c.custodyFormId} className={tableStyles.clickable} onClick={() => navigate(`/acknowledgements/${f.id}`)}>
                      <td><Link to={`/acknowledgements/${f.id}`} className={tableStyles.primaryLink} onClick={(e) => e.stopPropagation()}>{f.number}</Link><span className={tableStyles.sub}>{isCompanyTransfer(f) ? t('{kind}, company transfer', { kind: t(DOCUMENT_KIND_LABEL[f.kind]) }) : t(DOCUMENT_KIND_LABEL[f.kind])}</span></td>
                      <td>{f.employeeId ? <Link to={`/employees/${f.employeeId}`} onClick={(e) => e.stopPropagation()}>{f.employeeName}</Link> : f.employeeName}</td>
                      <td><DocumentStatus form={f} lines={lists.custodyItems} numberOf={numberOf} />{live && isPendingDocument(f) ? null : live ? <> <Pill tone="ok">{live}</Pill></> : null}</td>
                      <td className={tableStyles.hideSm}>{isImportedDocument(f) ? <Pill tone="neutral">{t(FROM_IMPORT)}</Pill> : <Pill tone={c.linkSource === 'manual' ? 'neutral' : 'accent'}>{t(LINK_SOURCE_LABEL[c.linkSource])}</Pill>}</td>
                    </tr>
                  );
                })}</tbody>
              </Table>
              </TableWrap>
            )}
          </Panel> : null}
        </div> : null}
      </div>
      <div className={styles.below}>
          {seesHolders ? <Panel title={t('Holder history ({count})', { count: history.length })}>
            {!history.length ? <EmptyState title={t('Never held by anyone')} /> : (
              <TableWrap>
                <Table compact>
                  <thead><tr><th>{t('Employee')}</th><th>{t('From')}</th><th>{t('To')}</th><th>{t('Out')}</th><th>{t('In')}</th><th>{t('Document')}</th></tr></thead>
                  <tbody>{history.map((a) => {
                    const e = a.employeeId ? employeeById.get(a.employeeId) : undefined;
                    const f = a.custodyFormId ? formById.get(a.custodyFormId) : undefined;
                    return (
                      <tr key={a.id}>
                        <td>{e ? <Link to={`/employees/${e.id}`}>{e.name}</Link> : a.employeeId ? <Link to={`/employees/${a.employeeId}`}>{a.employeeName}</Link> : a.employeeName}</td>
                        <td>{formatDate(a.assignedOn)}</td>
                        <td>{a.returnedOn ? <>{formatDate(a.returnedOn)}<span className={tableStyles.sub}>{a.returnReason ? t(RETURN_REASON_LABEL[a.returnReason]) : ''}</span></> : <span className={tableStyles.primary}>{t('Still held')}</span>}</td>
                        <td>{t(CONDITION_LABEL[a.conditionOut])}</td>
                        <td>{a.conditionIn ? t(CONDITION_LABEL[a.conditionIn]) : <span className="muted">—</span>}</td>
                        <td>{a.custodyFormId ? <Link to={`/acknowledgements/${a.custodyFormId}`}>{f ? t(documentRef(f.number)) : t('Open the document')}</Link> : <span className="muted">—</span>}</td>
                      </tr>
                    );
                  })}</tbody>
                </Table>
              </TableWrap>
            )}
          </Panel> : null}
          {canSee('item.maintenance') ? <ItemMaintenanceHistory itemId={item.id} /> : null}
          {canSee('activity') ? <RecordActivity filter={{ entityType: 'item', entityId: id }} /> : null}
      </div>

      {dialog === 'edit' ? <ItemFormDialog destination={company.id} kind={item.kind} types={typesInUse(lists.items)} item={item} onClose={() => setDialog(null)} /> : null}
      {dialog === 'assign' ? <AssignItemDialog item={item} onClose={() => setDialog(null)} /> : null}
      {dialog === 'maintenance' ? <MoveToMaintenanceDialog item={item} holderName={holder?.name ?? open?.employeeName ?? null} stock={lists.items.filter((it) => it.status === 'in_stock')} onClose={() => setDialog(null)} /> : null}
      {dialog === 'company' ? <SetCompanyDialog item={item} companies={companies} onDone={followCompany} onClose={() => setDialog(null)} /> : null}
      {dialog === 'takeBack' ? <TakeBackDialog holderName={holder?.name ?? open?.employeeName ?? t('the employee')} employee={holder?.status === 'active' && !companyTransfer ? holder : undefined} items={[item]} onClose={() => setDialog(null)} /> : null}
      {dialog === 'transfer' && holder ? <TransferDialog items={[item]} holder={holder} candidates={candidates} onClose={() => setDialog(null)} /> : null}
      <ConfirmDialog open={dialog === 'retire'} title={t('Retire {name}', { name: item.name })} message={t('Retired items stay in the records with their history but cannot go on an acknowledgement.')} confirmLabel={t('Retire')}
        onConfirm={async () => { await run(() => source.items.setRetired(item.id, true), { success: t('{name} retired', { name: item.name }), rethrow: true }); }} onClose={() => setDialog(null)} />
      <ConfirmDialog open={dialog === 'kind'} title={isDevice ? t('Make {name} an accessory', { name: item.name }) : t('Make {name} a device', { name: item.name })}
        message={isDevice ? t('It moves to the Accessories list. Nothing else about it changes.') : t('It moves to the Devices list. Nothing else about it changes.')} confirmLabel={isDevice ? t('Make accessory') : t('Make device')}
        onConfirm={async () => { await run(() => source.items.setKind(item.id, item.kind === 'device' ? 'accessory' : 'device'), { success: isDevice ? t('{name} is now an accessory', { name: item.name }) : t('{name} is now a device', { name: item.name }), rethrow: true }); }} onClose={() => setDialog(null)} />
      <ConfirmDialog open={dialog === 'unretire'} title={t('Put {name} back in stock', { name: item.name })} message={t('It is no longer retired and is in stock again, free to go on an acknowledgement.')} confirmLabel={t('Put back in stock')}
        onConfirm={async () => { await run(() => source.items.setRetired(item.id, false), { success: t('{name} is back in stock', { name: item.name }), rethrow: true }); }} onClose={() => setDialog(null)} />
      <ConfirmDialog open={dialog === 'unpaid'} title={t('Move {name} back to Unpaid stock', { name: item.name })} message={t('It leaves {company}, becomes New again, and a note is added saying which company and employee it went to, the dates, and that it came back.', { company: company.name })} confirmLabel={t('Move to Unpaid stock')}
        onConfirm={async () => { await run(() => source.items.returnToUnpaidStock(item.id), { success: t('{name} is back in Unpaid stock', { name: item.name }), rethrow: true }); }} onClose={() => setDialog(null)} />
      <ConfirmDialog open={dialog === 'delete'} title={t('Delete {name}', { name: item.name })} message={t('The item goes to Recovery and can be restored from there within 30 days. After that it is removed for good, with its holder history.')} confirmLabel={t('Delete')} danger
        onConfirm={async () => { await run(() => source.items.remove(item.id), { success: t('{name} moved to Recovery', { name: item.name }), rethrow: true }); navigate('/inventory'); }} onClose={() => setDialog(null)} />
    </>
  );
}
