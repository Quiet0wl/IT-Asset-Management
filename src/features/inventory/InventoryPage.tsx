import { useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useScope } from '@/app/providers/CompanyProvider';
import { useSession } from '@/app/providers/SessionProvider';
import { useDataSource } from '@/data/DataSourceContext';
import { useItemAssignments, useItemsWithoutCompany, useItNotes, useScopeLists, useSuppliers, useUnpaidStock } from '@/data/hooks';
import { CompanyTag, companyName } from '@/layout/CompanyTag';
import { useAction } from '@/data/useAction';
import type { Item, ItemKind } from '@/data/types';
import { Button } from '@/ui/Button';
import { ConfirmDialog } from '@/ui/ConfirmDialog';
import { Pager, usePaging } from '@/ui/Pager';
import { IconButton } from '@/ui/IconButton';
import { SearchInput } from '@/ui/Input';
import { Select } from '@/ui/Select';
import { ColumnHead, FilterChips, useListFilters } from '@/ui/ListFilters';
import { Table, TableWrap, tableStyles } from '@/ui/Table';
import { ConditionPill, ItemStatusDot, Pill, RatingPill } from '@/ui/Pill';
import { EmptyState, ErrorBlock, Loading, PageHeader, Segmented, Stat, Stats, Toolbar, toolbarSearchClass } from '@/ui/blocks';
import { BoxIcon, DownloadIcon, MaintenanceIcon, PlusIcon, QrIcon, SwapIcon, UploadIcon, UserIcon } from '@/ui/icons';
import { useToast } from '@/ui/Toast';
import { holderMap, holderNames, inUnpaidStock, typesInUse, UNPAID_STOCK } from '@/lib/derive';
import { CONDITIONS, CONDITION_LABEL, ITEM_STATUSES, ITEM_STATUS_LABEL, KIND_LABEL, KIND_PLURAL } from '@/lib/format';
import { applyFilters, sortRows, type FilterColumn } from '@/lib/list-filters';
import { itemSearchText } from '@/lib/search';
import { newestBestFirst, ratingOrder, RATINGS } from '@/lib/rating';
import { usePersistentState } from '@/lib/usePersistentState';
import { useIsPhone, useMediaQuery } from '@/lib/useIsPhone';
import { exportRows } from '@/lib/excel';
import { errorMessage } from '@/lib/errors';
import { num, t } from '@/i18n/translate';
import { bareColour, colour, itemType, localValue } from '@/i18n/values';
import { ItemFormDialog } from './ItemFormDialog';
import { UNPAID } from './item-draft';
import { AddFromPhotoDialog } from './photo/AddFromPhotoDialog';
import { MoveToMaintenanceDialog } from '@/features/maintenance/MoveToMaintenanceDialog';
import { AssignItemDialog } from '@/features/custody/AssignItemDialog';
import { ItNoteCell } from './ItNoteCell';
import styles from './inventory.module.css';

const CHOOSE_COMPANY = 'Choose a company in the menu first: the item is added to that company.';
const CARDS_QUERY = '(max-width: 1023px)';

type Scope = 'company' | 'unpaid' | 'none';
type Section = 'ours' | 'unpaid';
type Tab = 'stock' | 'assigned';

export function InventoryPage() {
  const { all, company, companies, name: scopeName } = useScope();
  const { isAdmin, canSee, canEdit } = useSession();
  const seesItNotes = canSee('item.it_notes');
  const itNotes = useItNotes(seesItNotes);
  const source = useDataSource();
  const navigate = useNavigate();
  const toast = useToast();
  const lists = useScopeLists();
  const unowned = useItemsWithoutCompany();
  const unpaid = useUnpaidStock();
  const suppliers = useSuppliers();
  const { run } = useAction();
  const [params, setParams] = useSearchParams();
  const kind: ItemKind = params.get('kind') === 'accessory' ? 'accessory' : 'device';
  const seesOurs = canSee('inventory.stock', 'inventory.assigned');
  const seesUnpaid = canSee('inventory.unpaid');
  const section: Section = !seesOurs || (seesUnpaid && params.get('scope') === 'unpaid') ? 'unpaid' : 'ours';
  const seesStock = section === 'unpaid' || canSee('inventory.stock');
  const seesAssigned = canSee('inventory.assigned');
  const tab: Tab = seesAssigned && (params.get('tab') === 'assigned' || !seesStock) ? 'assigned' : 'stock';
  const [ourScope, setScope] = usePersistentState<Exclude<Scope, 'unpaid'>>('inventory:our-scope', 'company');
  const phone = useIsPhone();
  const scope: Scope = section === 'unpaid' ? 'unpaid' : ourScope;
  const cards = useMediaQuery(CARDS_QUERY);
  const filters = useListFilters('inventory');
  const [adding, setAdding] = useState<'form' | 'photo' | null>(null);
  const [repairing, setRepairing] = useState<Item | null>(null);
  const [swapping, setSwapping] = useState<Item | null>(null);
  const [assigning, setAssigning] = useState<Item | null>(null);

  const outside = scope === 'unpaid' ? unpaid : scope === 'none' ? unowned : null;
  const pool = outside ? outside.data ?? [] : lists.items;
  const heldUnpaid = useMemo(() => (unpaid.data ?? []).filter((it) => it.status !== 'in_stock').map((it) => it.id), [unpaid.data]);
  const unpaidAssignments = useItemAssignments(heldUnpaid, scope === 'unpaid' && heldUnpaid.length > 0);
  const names = useMemo(() => holderNames(scope === 'unpaid' ? unpaidAssignments.data ?? [] : lists.assignments), [scope, unpaidAssignments.data, lists.assignments]);
  const supplierName = useMemo(() => { const byId = new Map((suppliers.data ?? []).map((s) => [s.id, localValue(s.name)])); return (it: Item) => (inUnpaidStock(it) ? byId.get(it.supplierId ?? '') ?? '' : ''); }, [suppliers.data]);
  const holders = useMemo(() => holderMap(lists.assignments, lists.employees), [lists.assignments, lists.employees]);
  const holderName = useMemo(() => (it: Item) => holders.get(it.id)?.name ?? names.get(it.id) ?? '', [holders, names]);
  const itNote = useMemo(() => (it: Item) => (seesItNotes ? itNotes.data?.[it.id] ?? '' : ''), [seesItNotes, itNotes.data]);
  const ofKind = useMemo(() => pool.filter((it) => it.kind === kind), [pool, kind]);
  const inTab = useMemo(() => ofKind.filter((it) => (tab === 'stock' ? it.status === 'in_stock' : holderName(it) !== '')), [ofKind, tab, holderName]);

  const col = useMemo(() => {
    const state: FilterColumn<Item> = {
      key: 'state', label: t('State'), value: (it) => ITEM_STATUS_LABEL[it.status],
      order: ITEM_STATUSES.map((s) => ITEM_STATUS_LABEL[s]),
    };
    return {
      company: { key: 'company', label: t('Company'), value: (it: Item) => companyName(companies, it.companyId) } as FilterColumn<Item>,
      brand: { key: 'brand', label: t('Brand'), value: (it: Item) => it.brand } as FilterColumn<Item>,
      model: { key: 'model', label: t('Model'), value: (it: Item) => it.model } as FilterColumn<Item>,
      supplier: { key: 'supplier', label: t('Supplier'), value: supplierName } as FilterColumn<Item>,
      type: { key: 'type', label: t('Type'), value: (it: Item) => it.category, shown: itemType } as FilterColumn<Item>,
      colour: { key: 'colour', label: t('Colour'), value: (it: Item) => it.color, shown: colour } as FilterColumn<Item>,
      condition: { key: 'condition', label: t('Condition'), value: (it: Item) => CONDITION_LABEL[it.condition], order: CONDITIONS.map((c) => CONDITION_LABEL[c]) } as FilterColumn<Item>,
      rating: { key: 'rating', label: t('Rating'), value: (it: Item) => it.rating, order: RATINGS } as FilterColumn<Item>,
      state,
      holder: { key: 'holder', label: t('Holder'), value: holderName } as FilterColumn<Item>,
    };
  }, [holderName, supplierName, companies]);
  const byCompany = all && scope === 'company';
  const columns = useMemo(() => Object.values(col).filter((c) => byCompany || c.key !== 'company'), [col, byCompany]);
  const rows = useMemo(() => {
    const matching = applyFilters(inTab, columns, filters.state, filters.search, (it) => itemSearchText(it, `${holderName(it)} ${supplierName(it)} ${itNote(it)}`));
    if (!filters.sort) return kind === 'device' ? [...matching].sort(newestBestFirst) : matching;
    return sortRows(matching, filters.sort, {
      company: (it) => companyName(companies, it.companyId), item: (it) => it.name, type: (it) => it.category, serial: (it) => it.serial ?? '', colour: (it) => it.color, condition: (it) => it.condition, rating: (it) => ratingOrder(it.rating), state: (it) => ITEM_STATUSES.indexOf(it.status), holder: holderName,
    });
  }, [inTab, columns, filters.state, filters.search, filters.sort, holderName, supplierName, itNote, kind, companies]);
  const paging = usePaging(rows, 50, `${kind}:${tab}:${scope}:${all}:${filters.search}:${JSON.stringify(filters.state)}`);

  const counts = { total: ofKind.length, inStock: ofKind.filter((it) => it.status === 'in_stock').length, held: ofKind.filter((it) => holderName(it) !== '').length };
  const poolLabel = scope === 'unpaid' ? UNPAID_STOCK : scope === 'none' ? 'No company' : scopeName;
  const noDestination = all && scope !== 'unpaid';
  const noun = KIND_PLURAL[kind].toLowerCase();
  const isDevice = kind === 'device';
  const scopeShown = all ? t('All companies') : scopeName;
  const poolShown = scope === 'unpaid' ? t(UNPAID_STOCK) : scope === 'none' ? t('No company') : scopeShown;

  const go = (next: { kind?: ItemKind; tab?: Tab; section?: Section }) => {
    const nextKind = next.kind ?? kind;
    const nextTab = next.tab ?? tab;
    const nextSection = next.section ?? section;
    setParams({ ...(nextSection === 'unpaid' ? { scope: 'unpaid' } : {}), ...(nextKind === 'accessory' ? { kind: 'accessory' } : {}), ...(nextTab === 'assigned' ? { tab: 'assigned' } : {}) });
    filters.clear();
  };

  const swapKind = (it: Item) => run(() => source.items.setKind(it.id, it.kind === 'device' ? 'accessory' : 'device'),
    { success: it.kind === 'device' ? t('{name} is now an accessory', { name: it.name }) : t('{name} is now a device', { name: it.name }), rethrow: true });

  const showSupplier = tab === 'stock' && scope === 'unpaid';
  const exportList = async () => {
    try {
      await exportRows(rows.map((it) => ({
        Type: it.category, Name: it.name, Brand: it.brand, Model: it.model, Serial: it.serial, Specification: it.specs, Colour: bareColour(it.color),
        Condition: CONDITION_LABEL[it.condition], Rating: it.rating, State: ITEM_STATUS_LABEL[it.status], Holder: holderName(it), Company: byCompany ? companyName(companies, it.companyId) : poolLabel, ...(showSupplier ? { Supplier: supplierName(it) } : {}), Notes: it.notes,
      })), KIND_PLURAL[kind], `${poolLabel} ${noun} ${tab === 'stock' ? 'in stock' : 'assigned'} ${new Date().toISOString().slice(0, 10)}.xlsx`);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const types = useMemo(() => typesInUse([...lists.items, ...(unpaid.data ?? [])]), [lists.items, unpaid.data]);
  const pending = outside ? outside.isPending : lists.isPending;
  const failure = outside ? (outside.error ? errorMessage(outside.error) : null) : lists.error;
  const scopes: Array<{ value: Exclude<Scope, 'unpaid'>; label: string; count?: number }> = [
    { value: 'company', label: scopeShown }, { value: 'none', label: t('No company'), count: unowned.data?.length },
  ];
  const mayAdd = canEdit(section === 'unpaid' ? 'inventory.unpaid' : 'inventory.stock');
  const rowActions = canEdit('item.actions');
  const rowButton = (label: string, icon: ReactNode, onClick: () => void, blocked?: string) => (cards
    ? <><Button size="sm" icon={icon} onClick={onClick} disabled={Boolean(blocked)}>{label}</Button>{blocked ? <span className={styles.reason}>{blocked}</span> : null}</>
    : <IconButton label={blocked ? `${label}: ${blocked}` : label} onClick={onClick} disabled={Boolean(blocked)}>{icon}</IconButton>);
  const columnCount = 7 + (byCompany ? 1 : 0) + (showSupplier ? 1 : 0) + (seesItNotes ? 1 : 0) + (rowActions ? 1 : 0);

  return (
    <>
      <PageHeader
        title={t('Inventory')}
        actions={<Segmented label={t('Kind')} value={kind} onChange={(next) => go({ kind: next })} options={[
          { value: 'device', label: t('Devices'), count: pool.filter((it) => it.kind === 'device').length },
          { value: 'accessory', label: t('Accessories'), count: pool.filter((it) => it.kind === 'accessory').length },
        ]} />}
      />
      {seesOurs && seesUnpaid ? (
        <nav className={styles.sections} aria-label={t('Stock')}>
          {([['ours', t('Our stock'), t('The devices of our companies')], ['unpaid', t(UNPAID_STOCK), t('Stored with us; procurement’s until they are bought')]] as const).map(([value, label, hint]) => (
            <button key={value} type="button" className={styles.section} aria-current={section === value ? 'page' : undefined} onClick={() => go({ section: value, tab: 'stock' })}>
              <span className={styles.sectionLabel}>{label}{value === 'unpaid' && unpaid.data ? <span className={styles.sectionCount}>{num(unpaid.data.length)}</span> : null}</span>
              <span className={styles.sectionHint}>{hint}</span>
            </button>
          ))}
        </nav>
      ) : null}
      {seesAssigned ? (
        <Stats>
          <Stat value={num(counts.total)} label={isDevice ? t('Devices of {pool}', { pool: poolShown }) : t('Accessories of {pool}', { pool: poolShown })} tone="main" />
          <Stat value={num(counts.inStock)} label={t('In stock')} />
          <Stat value={num(counts.held)} label={t('With employees')} />
        </Stats>
      ) : null}
      {seesAssigned && seesStock ? (
        <div className={styles.tabs}>
          <Segmented label={t('List')} value={tab} onChange={(next) => go({ tab: next })} options={[
            { value: 'stock', label: t('Stock'), count: counts.inStock },
            { value: 'assigned', label: t('Assigned'), count: counts.held },
          ]} />
        </div>
      ) : null}
      {phone && section === 'ours' ? (
        <div className={styles.tabs}>
          <Segmented label={t('Company')} value={ourScope} onChange={setScope} options={scopes} />
        </div>
      ) : null}
      <Toolbar end={<>
        <Button icon={<DownloadIcon size={16} />} onClick={() => void exportList()} disabled={!rows.length}>{t('Export')}</Button>
        {isAdmin && section === 'ours' ? (all
          ? <Button icon={<UploadIcon size={16} />} disabled title={t(CHOOSE_COMPANY)}>{t('Import')}</Button>
          : <Link to="/settings/import?kind=items"><Button icon={<UploadIcon size={16} />}>{t('Import')}</Button></Link>) : null}
        {mayAdd ? <Button icon={<BoxIcon size={16} />} onClick={() => setAdding('photo')} disabled={noDestination} title={noDestination ? t(CHOOSE_COMPANY) : undefined}>{t('Add from photo')}</Button> : null}
        {mayAdd ? <Button variant="primary" icon={<PlusIcon size={16} />} onClick={() => setAdding('form')} disabled={noDestination} title={noDestination ? t(CHOOSE_COMPANY) : undefined}>{isDevice ? t('Add device') : t('Add accessory')}</Button> : null}
      </>}>
        <SearchInput className={toolbarSearchClass} placeholder={t('Search every field: name, type, serial, specification, notes, holder…')} value={filters.search} onChange={(e) => filters.setSearch(e.target.value)} aria-label={isDevice ? t('Search devices') : t('Search accessories')} />
        {section === 'unpaid' || phone ? null : (
          <Select aria-label={t('Company')} value={ourScope} onChange={(e) => setScope(e.target.value as Exclude<Scope, 'unpaid'>)} options={scopes.map((s) => ({ value: s.value, label: s.count ? `${s.label} (${num(s.count)})` : s.label }))} />
        )}
      </Toolbar>
      <FilterChips columns={columns} filters={filters} />

      {pending ? <Loading /> : failure ? <ErrorBlock message={failure} onRetry={outside ? () => void outside.refetch() : lists.refetch} /> : (
        <TableWrap foot={<>
          <Pager paging={paging} noun={tab === 'stock' ? (isDevice ? t('devices in stock') : t('accessories in stock')) : (isDevice ? t('devices with employees') : t('accessories with employees'))} />
          {rows.length === inTab.length ? null : <span>{t('{shown} of {total} match the search and filters', { shown: rows.length, total: inTab.length })}</span>}
        </>}>
          <Table>
            <thead><tr>
              {byCompany ? <ColumnHead label={t('Company')} sortKey="company" filters={filters} rows={inTab} columns={[col.company]} /> : null}
              <ColumnHead label={t('Item')} sortKey="item" filters={filters} rows={inTab} columns={[col.brand, col.model]} className={isDevice ? [tableStyles.main, styles.itemColumn].join(' ') : styles.accessoryColumn} />
              <ColumnHead label={t('Type')} sortKey="type" filters={filters} rows={inTab} columns={[col.type]} className={tableStyles.fit} />
              <ColumnHead label={t('Serial')} sortKey="serial" filters={filters} />
              {tab === 'stock' ? <>
                <ColumnHead label={t('Specification')} filters={filters} className={tableStyles.hideSm} />
                <ColumnHead label={t('Colour')} sortKey="colour" filters={filters} rows={inTab} columns={[col.colour]} className={[tableStyles.hideSm, tableStyles.fit].join(' ')} />
              </> : null}
              <ColumnHead label={t('Condition')} sortKey="condition" filters={filters} rows={inTab} columns={[col.condition]} className={tableStyles.fit} />
              <ColumnHead label={t('Rating')} sortKey="rating" filters={filters} rows={inTab} columns={[col.rating]} className={tableStyles.fit} />
              {tab === 'assigned' ? <>
                <ColumnHead label={t('State')} sortKey="state" filters={filters} rows={inTab} columns={[col.state]} className={tableStyles.fit} />
                <ColumnHead label={t('Holder')} sortKey="holder" filters={filters} rows={inTab} columns={[col.holder]} className={styles.holderColumn} />
              </> : null}
              {showSupplier ? <ColumnHead label={t('Supplier')} filters={filters} rows={inTab} columns={[col.supplier]} /> : null}
              {seesItNotes ? <ColumnHead label={t('IT notes')} filters={filters} /> : null}
              {rowActions ? <th className={tableStyles.actions} /> : null}
            </tr></thead>
            <tbody>
              {!rows.length ? (
                <tr><td colSpan={columnCount}>
                  <EmptyState title={inTab.length ? t('Nothing matches')
                    : tab === 'assigned' ? (isDevice ? t('No devices with employees') : t('No accessories with employees'))
                      : scope === 'unpaid' ? (isDevice ? t('No devices in Unpaid stock') : t('No accessories in Unpaid stock'))
                        : scope === 'none' ? (isDevice ? t('No devices without a company') : t('No accessories without a company'))
                          : (isDevice ? t('No devices in stock') : t('No accessories in stock'))}>
                    {inTab.length ? t('Clear the search or the filters.') : tab === 'assigned' ? t('Items appear here when they are handed to an employee.') : scope === 'none' ? t('Every item in stock has a company.') : !mayAdd ? null : scope === 'unpaid' ? t('Add a new item and choose Unpaid stock as where it goes.') : isDevice ? t('Add a device or import a list.') : t('Add a accessory or import a list.')}
                  </EmptyState>
                </td></tr>
              ) : paging.rows.map((it) => {
                const holder = holders.get(it.id);
                return (
                  <tr key={it.id} className={tableStyles.clickable} onClick={() => navigate(`/items/${it.id}`)}>
                    {byCompany ? <td><CompanyTag companyId={it.companyId} /></td> : null}
                    <td>
                      <Link to={`/items/${it.id}`} className={tableStyles.primaryLink} onClick={(e) => e.stopPropagation()}>{it.name}</Link>
                      <span className={tableStyles.sub}>{[it.brand, it.model === it.name ? '' : it.model].filter(Boolean).join(' ') || t(KIND_LABEL[it.kind])}</span>
                    </td>
                    <td className={tableStyles.nowrap}>{itemType(it.category) || <span className="muted">{t('Not set')}</span>}</td>
                    <td className={[styles.serial, tableStyles.nowrap].join(' ')}>{it.serial ? <span className={styles.serialText}>{it.serial}</span> : <span className="muted">{t('No serial')}</span>}</td>
                    {tab === 'stock' ? <>
                      <td className={[tableStyles.hideSm, tableStyles.clip, 'muted'].join(' ')} title={it.specs}>{it.specs}</td>
                      <td className={[tableStyles.hideSm, tableStyles.nowrap].join(' ')}>{it.color ? colour(it.color) : <span className="muted">—</span>}</td>
                    </> : null}
                    <td className={tableStyles.nowrap}><ConditionPill condition={it.condition} /></td>
                    <td className={tableStyles.nowrap}><RatingPill rating={it.rating} /></td>
                    {tab === 'assigned' ? <>
                      <td className={tableStyles.nowrap}><ItemStatusDot status={it.status} /></td>
                      <td>{holder ? <Link to={`/employees/${holder.id}`} onClick={(e) => e.stopPropagation()}>{holder.name}</Link> : holderName(it)}</td>
                    </> : null}
                    {showSupplier ? <td>{supplierName(it) || <span className="muted">—</span>}</td> : null}
                    {seesItNotes ? <td className={styles.itNote} onClick={(e) => e.stopPropagation()}><ItNoteCell itemId={it.id} itemName={it.name} note={itNote(it)} editable={canEdit('item.it_notes')} /></td> : null}
                    {rowActions ? (
                      <td className={tableStyles.actions} onClick={(e) => e.stopPropagation()}>
                        {it.status === 'in_stock' ? rowButton(t('Assign to employee'), <UserIcon size={15} />, () => setAssigning(it), it.companyId || it.supplierId ? undefined : t('Give it a company first.')) : null}
                        {it.status === 'in_stock' && it.companyId ? rowButton(t('Move to maintenance'), <MaintenanceIcon size={15} />, () => setRepairing(it)) : null}
                        {canEdit('item.details') ? rowButton(it.kind === 'device' ? t('Make accessory') : t('Make device'), <SwapIcon size={15} />, () => setSwapping(it)) : null}
                        {rowButton(t('Print label'), <QrIcon size={15} />, () => navigate(`/items/${it.id}/label`))}
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </Table>
        </TableWrap>
      )}
      {scope === 'none' && inTab.length ? <p className="muted" style={{ marginTop: 10 }}><Pill tone="warn">{t('No company')}</Pill> {t('These items are in stock but belong to no company yet. Open one to give it a company.')}</p> : null}

      {adding === 'form' ? <ItemFormDialog destination={scope === 'unpaid' ? UNPAID : company.id} kind={kind} types={types} onClose={() => setAdding(null)} /> : null}
      <ConfirmDialog
        open={Boolean(swapping)}
        title={swapping ? (swapping.kind === 'device' ? t('Make {name} an accessory', { name: swapping.name }) : t('Make {name} a device', { name: swapping.name })) : ''}
        message={swapping ? (swapping.kind === 'device' ? t('It moves to the Accessories list. Nothing else about it changes.') : t('It moves to the Devices list. Nothing else about it changes.')) : ''}
        confirmLabel={swapping?.kind === 'device' ? t('Make accessory') : t('Make device')}
        onConfirm={async () => { if (swapping) await swapKind(swapping); }}
        onClose={() => setSwapping(null)}
      />
      {repairing ? <MoveToMaintenanceDialog item={repairing} holderName={null} stock={[]} onClose={() => setRepairing(null)} /> : null}
      {assigning ? <AssignItemDialog item={assigning} onClose={() => setAssigning(null)} /> : null}
      {adding === 'photo' ? <AddFromPhotoDialog destination={scope === 'unpaid' ? UNPAID : company.id} kind={kind} types={types} onClose={() => setAdding(null)} /> : null}
    </>
  );
}
