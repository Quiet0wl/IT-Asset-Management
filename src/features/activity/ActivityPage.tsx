import { useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { useActiveCompany, useCompany } from '@/app/providers/CompanyProvider';
import type { ActivityFilter, ActivitySource } from '@/data/types';
import { Button } from '@/ui/Button';
import { SearchInput } from '@/ui/Input';
import { DateInput } from '@/ui/DateInput';
import { Select } from '@/ui/Select';
import { EmptyState, ErrorBlock, Loading, PageHeader, Panel, PanelBody, Toolbar, toolbarSearchClass } from '@/ui/blocks';
import { ActivityList } from './ActivityList';
import { ACTION_OPTIONS, ENTITY_OPTIONS } from './describe';
import { EMPTY_FILTER, useActivity } from './useActivity';
import { usePersistentState } from '@/lib/usePersistentState';
import styles from './ActivityList.module.css';
import { t } from '@/i18n/translate';
import { tx } from '@/i18n/tx';

export function ActivityPage() {
  const company = useActiveCompany();
  const { companies, all: allCompanies } = useCompany();
  const [params] = useSearchParams();
  const [chosenScope, setScope] = usePersistentState<'company' | 'all'>('activity:scope', 'company');
  const scope = allCompanies ? 'all' : chosenScope;
  const [search, setSearch] = usePersistentState('activity:search', '');
  const [source, setSource] = usePersistentState<ActivitySource | ''>('activity:source', '');
  const [action, setAction] = usePersistentState('activity:action', '');
  const [entityType, setEntityType] = usePersistentState('activity:entity', '');
  const [from, setFrom] = usePersistentState('activity:from', '');
  const [to, setTo] = usePersistentState('activity:to', '');
  const employeeId = params.get('employee') ?? '';
  const entityId = params.get('entity') ?? '';

  const filter = useMemo<ActivityFilter>(() => ({
    ...EMPTY_FILTER, companyId: scope === 'company' && !employeeId && !entityId ? company.id : null,
    search, source, action, entityType, entityId, employeeId, from, to,
  }), [scope, company.id, search, source, action, entityType, entityId, employeeId, from, to]);
  const query = useActivity(filter, 50);
  const entries = query.data?.pages.flatMap((p) => p.entries) ?? [];
  const pinned = employeeId || entityId;
  const filtered = Boolean(search.trim() || source || action || entityType || from || to);
  const clear = () => { setSearch(''); setSource(''); setAction(''); setEntityType(''); setFrom(''); setTo(''); };

  return (
    <>
      <PageHeader
        title={t('Activity')}
        actions={<Select aria-label={t('Scope')} value={scope} onChange={(e) => setScope(e.target.value as 'company' | 'all')} options={[{ value: 'company', label: t('Only {company}', { company: company.name }) }, { value: 'all', label: t('All companies') }]} disabled={Boolean(pinned) || allCompanies} />}
      />
      {pinned ? <p className="muted" style={{ marginBottom: 12 }}>{tx("Showing one record's activity. {link}", { link: <a href="/activity">{t('Show everything')}</a> })}</p> : null}
      <Toolbar>
        <SearchInput className={toolbarSearchClass} placeholder={t('Search every field: record, person, action, employee, document…')} value={search} onChange={(e) => setSearch(e.target.value)} aria-label={t('Search activity')} />
        <Select aria-label={t('Source')} value={source} onChange={(e) => setSource(e.target.value as ActivitySource | '')} options={[{ value: '', label: t('People and automatic') }, { value: 'user', label: t('People only') }, { value: 'system', label: t('Automatic only') }]} />
        <Select aria-label={t('Action')} value={action} onChange={(e) => setAction(e.target.value)} options={ACTION_OPTIONS.map((o) => ({ ...o, label: t(o.label) }))} />
        <Select aria-label={t('Record type')} value={entityType} onChange={(e) => setEntityType(e.target.value)} options={ENTITY_OPTIONS.map((o) => ({ ...o, label: t(o.label) }))} />
        <span className={styles.date}><span>{t('From')}</span><DateInput aria-label={t('From')} value={from} max={to || undefined} onChange={setFrom} /></span>
        <span className={styles.date}><span>{t('To')}</span><DateInput aria-label={t('To')} value={to} min={from || undefined} onChange={setTo} /></span>
        <Button size="sm" variant="ghost" onClick={clear} disabled={!filtered}>{t('Clear filters')}</Button>
      </Toolbar>
      <Panel>
        <PanelBody>
          {query.isPending ? <Loading /> : query.error ? <ErrorBlock message={(query.error as Error).message} onRetry={() => void query.refetch()} />
            : !entries.length ? <EmptyState title={t('No activity matches')}>{t('Widen the filters or the date range.')}</EmptyState>
              : <>
                <ActivityList entries={entries} showCompany={scope === 'all' && companies.length > 1} />
                {query.hasNextPage ? <div style={{ marginTop: 14 }}><Button onClick={() => void query.fetchNextPage()} loading={query.isFetchingNextPage}>{t('Load older entries')}</Button></div> : null}
              </>}
        </PanelBody>
      </Panel>
    </>
  );
}
