import { useMemo } from 'react';
import { useQueries } from '@tanstack/react-query';
import { Link } from 'react-router';
import { useCompany, useScope } from '@/app/providers/CompanyProvider';
import { useSession } from '@/app/providers/SessionProvider';
import { ACTIVITY_SHOWN } from '@/app/features';
import { useDataSource } from '@/data/DataSourceContext';
import type { ItemKind } from '@/data/types';
import { useScopeLists, useScopeMaintenance, useUnpaidStock } from '@/data/hooks';
import { keys } from '@/data/keys';
import { num, t } from '@/i18n/translate';
import { everyColour } from '@/layout/CompanyTag';
import { Table, TableWrap, tableStyles } from '@/ui/Table';
import { EmptyState, ErrorBlock, Loading, PageHeader, Panel, PanelBody } from '@/ui/blocks';
import { BoxIcon, CustodyIcon, EmployeesIcon, UploadIcon } from '@/ui/icons';
import { isPendingDocument } from '@/lib/derive';
import { ActivityList } from '@/features/activity/ActivityList';
import { EMPTY_FILTER, useActivity } from '@/features/activity/useActivity';
import { RATINGS } from '@/lib/rating';
import styles from './OverviewPage.module.css';

const RATING_COLUMNS = RATINGS;
const RECENT = 5;

interface Waiting { label: string; count: number; to: string; tone: 'warn' | 'bad' }

export function OverviewPage() {
  const scope = useScope();
  const { company, all } = scope;
  const { companies, setCompanyId, showAll } = useCompany();
  const { profile, isAdmin, canSee, canEdit } = useSession();
  const quick = [
    ...(canEdit('employees.list') ? [{ to: '/employees', icon: EmployeesIcon, label: 'Add an employee' }] : []),
    ...(canEdit('inventory.stock') ? [{ to: '/inventory', icon: BoxIcon, label: 'Add a device' }] : []),
    ...(canEdit('acknowledgements') ? [{ to: '/acknowledgements', icon: CustodyIcon, label: 'Upload an acknowledgement' }] : []),
    ...(isAdmin ? [{ to: '/settings/import', icon: UploadIcon, label: 'Import from Excel' }] : []),
  ];
  const source = useDataSource();
  const lists = useScopeLists();
  const unpaid = useUnpaidStock();
  const maintenance = useScopeMaintenance();
  const activity = useActivity({ ...EMPTY_FILTER, companyId: all ? null : company.id }, RECENT, canSee('activity') && ACTIVITY_SHOWN);
  const stocks = useQueries({
    queries: companies.map((c) => ({ queryKey: keys.items(c.id), queryFn: () => source.items.list(c.id) })),
    combine: (results) => ({ items: results.map((r) => r.data ?? []), pending: results.some((r) => r.isPending) }),
  });

  const devices = lists.items.filter((it) => it.kind === 'device' && it.status !== 'retired').length;
  const accessories = lists.items.filter((it) => it.kind === 'accessory' && it.status !== 'retired').length;
  const inStock = (kind: ItemKind) => lists.items.filter((it) => it.kind === kind && it.status === 'in_stock').length;
  const inMaintenance = maintenance.data?.length ?? 0;

  const tiles = [
    { label: 'Employees', value: lists.employees.length, to: '/employees', see: 'employees.list' as const },
    { label: 'Devices', value: devices, to: '/inventory', see: 'inventory.stock' as const },
    { label: 'Devices in stock', value: inStock('device'), to: '/inventory', see: 'inventory.stock' as const },
    { label: 'Accessories', value: accessories, to: '/inventory?kind=accessory', see: 'inventory.stock' as const },
    { label: 'Accessories in stock', value: inStock('accessory'), to: '/inventory?kind=accessory', see: 'inventory.stock' as const },
    { label: 'Unpaid stock', value: unpaid.data?.length ?? 0, to: '/inventory?scope=unpaid', see: 'inventory.unpaid' as const },
    { label: 'In maintenance', value: inMaintenance, to: '/maintenance', see: 'maintenance' as const },
  ].filter((tile) => canSee(tile.see));

  const waiting = useMemo<Waiting[]>(() => {
    return [
      { label: 'Acknowledgements awaiting signature', count: lists.custody.filter((f) => isPendingDocument(f) && f.kind !== 'return' && f.kind !== 'clearance').length, to: '/acknowledgements', tone: 'warn' as const },
      { label: 'Return and clearance forms awaiting signature', count: lists.custody.filter((f) => isPendingDocument(f) && (f.kind === 'return' || f.kind === 'clearance')).length, to: '/acknowledgements', tone: 'warn' as const },
      { label: 'Uploaded acknowledgements to check', count: lists.custody.filter((f) => f.needsReview).length, to: '/acknowledgements', tone: 'bad' as const },
      { label: 'Open maintenance cases', count: inMaintenance, to: '/maintenance', tone: 'warn' as const },
      { label: 'Devices without a serial number', count: lists.items.filter((it) => it.kind === 'device' && !it.serial && it.status !== 'retired').length, to: '/inventory', tone: 'warn' as const },
    ];
  }, [lists.custody, lists.items, inMaintenance]);
  const open = waiting.filter((w) => w.count > 0).length;

  const byRating = useMemo(() => companies.map((c, i) => {
    const inStock = (stocks.items[i] ?? []).filter((it) => it.status === 'in_stock');
    const stock = inStock.filter((it) => it.kind === 'device');
    const rated = RATING_COLUMNS.map((rating) => stock.filter((it) => it.rating === rating).length);
    return { company: c, rated, unrated: stock.length - rated.reduce((a, b) => a + b, 0), total: stock.length, accessories: inStock.length - stock.length };
  }), [companies, stocks.items]);
  const totals = RATING_COLUMNS.map((_, i) => byRating.reduce((sum, row) => sum + (row.rated[i] ?? 0), 0));

  const hour = new Date().getHours();
  const greeting = hour < 12 ? t('Good morning') : hour < 18 ? t('Good afternoon') : t('Good evening');
  const firstName = (profile?.displayName || profile?.email || '').split(/[\s@]/)[0] ?? '';
  const count = (n: number) => (n ? num(n) : <span className={styles.zero}>{num(0)}</span>);

  return (
    <>
      <PageHeader title={firstName ? t('{greeting}, {name}', { greeting, name: firstName }) : greeting} />
      {lists.isPending ? <Loading /> : lists.error ? <ErrorBlock message={lists.error} onRetry={lists.refetch} /> : <div className={styles.page}>
        <div className={styles.tiles}>
          {tiles.map((tile) => (
            <Link key={tile.label} to={tile.to} className={styles.tile}>
              <span className={styles.tileValue}>{num(tile.value)}</span>
              <span className={styles.tileLabel}>{t(tile.label)}</span>
            </Link>
          ))}
        </div>

        <div className={quick.length ? styles.pair : undefined}>
          <Panel title={<>{all ? t('Waiting in all companies') : t('Waiting in {company}', { company: company.name })}{open ? <span className={styles.openCount}>{num(open)}</span> : null}</>} className={[styles.fill, styles.waitingPanel].join(' ')}>
            <ul className={styles.waiting}>
              {waiting.map((w) => (
                <li key={w.label}>
                  <Link to={w.to} className={[styles.line, w.count ? styles[w.tone] : ''].join(' ')}>
                    <span className={styles.lineText}>{t(w.label)}</span>
                    <span className={styles.lineCount}>{count(w.count)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </Panel>
          {quick.length ? (
            <Panel title={t('Quick actions')} className={[styles.fill, styles.actionsPanel].join(' ')}>
              <div className={styles.actions}>
                {quick.map(({ to, icon: Icon, label }) => <Link key={label} to={to} className={styles.action}><Icon /><span>{t(label)}</span></Link>)}
              </div>
            </Panel>
          ) : null}
        </div>

        {canSee('inventory.stock') ? <Panel title={t('In stock by company: devices by rating, and accessories')} className={styles.stockPanel}>
          {stocks.pending ? <PanelBody><Loading /></PanelBody> : <div className={styles.stock}>
            <TableWrap cards={false}>
              <Table compact>
                <colgroup><col className={styles.companyCol} /></colgroup>
                <thead><tr><th>{t('Company')}</th>{RATING_COLUMNS.map((r) => <th key={r} className={tableStyles.num}>{t(r)}</th>)}<th className={tableStyles.num}>{t('No rating')}</th><th className={tableStyles.num}>{t('All devices')}</th><th className={tableStyles.num}>{t('Accessories')}</th></tr></thead>
                <tbody>
                  {byRating.map((row) => (
                    <tr key={row.company.id}>
                      <td>
                        <Link to="/inventory" className={styles.company} onClick={() => setCompanyId(row.company.id)} title={t('Open the stock of {company}', { company: row.company.name })}>
                          <span className={styles.swatch} style={{ background: row.company.color }} />{row.company.name}
                        </Link>
                      </td>
                      {row.rated.map((n, i) => <td key={RATING_COLUMNS[i]} className={tableStyles.num}>{count(n)}</td>)}
                      <td className={tableStyles.num}>{count(row.unrated)}</td>
                      <td className={[tableStyles.num, tableStyles.primary].join(' ')}>{num(row.total)}</td>
                      <td className={tableStyles.num}>{count(row.accessories)}</td>
                    </tr>
                  ))}
                  <tr className={styles.totalRow}>
                    <td className={tableStyles.primary}>{t('All companies')}</td>
                    {totals.map((n, i) => <td key={RATING_COLUMNS[i]} className={[tableStyles.num, tableStyles.primary].join(' ')}>{num(n)}</td>)}
                    <td className={[tableStyles.num, tableStyles.primary].join(' ')}>{num(byRating.reduce((sum, row) => sum + row.unrated, 0))}</td>
                    <td className={[tableStyles.num, tableStyles.primary].join(' ')}>{num(byRating.reduce((sum, row) => sum + row.total, 0))}</td>
                    <td className={[tableStyles.num, tableStyles.primary].join(' ')}>{num(byRating.reduce((sum, row) => sum + row.accessories, 0))}</td>
                  </tr>
                </tbody>
              </Table>
            </TableWrap>
          </div>}
        </Panel> : null}

        {canSee('activity') && ACTIVITY_SHOWN ? (
          <Panel title={t('Recent activity')} actions={<Link to="/activity">{t('All activity')}</Link>} className={styles.activityPanel}>
            <PanelBody>
              {activity.isPending ? <Loading /> : activity.error ? <ErrorBlock message={(activity.error as Error).message} onRetry={() => void activity.refetch()} />
                : !activity.data?.pages[0]?.entries.length ? <EmptyState title={t('Nothing has happened yet')} />
                  : <ActivityList entries={activity.data.pages.flatMap((p) => p.entries).slice(0, RECENT)} />}
            </PanelBody>
          </Panel>
        ) : null}

        <Panel title={t('Switch company')} className={styles.companiesPanel}>
          <PanelBody>
            <div className={styles.companies}>
              <button type="button" className={styles.companyBtn} aria-current={all} onClick={showAll}>
                <span className={styles.swatch} style={{ background: everyColour(companies) }} />{t('All companies')}
              </button>
              {companies.map((c) => (
                <button key={c.id} type="button" className={styles.companyBtn} aria-current={!all && c.id === company.id} onClick={() => setCompanyId(c.id)}>
                  <span className={styles.swatch} style={{ background: c.color }} />{c.name}
                </button>
              ))}
            </div>
          </PanelBody>
        </Panel>
      </div>}
    </>
  );
}
