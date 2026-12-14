import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { useNavigate } from 'react-router';
import { useQueries, useQuery } from '@tanstack/react-query';
import { useCompany } from '@/app/providers/CompanyProvider';
import { useSession } from '@/app/providers/SessionProvider';
import { useDataSource } from '@/data/DataSourceContext';
import { keys } from '@/data/keys';
import { isArabic } from '@/i18n/language';
import { t } from '@/i18n/translate';
import { itemType, localValue } from '@/i18n/values';
import type { Assignment, CustodyForm, Employee, Item } from '@/data/types';
import { canOpen } from '@/lib/access';
import { holderNames, UNPAID_STOCK } from '@/lib/derive';
import { matchesSearch } from '@/lib/list-filters';
import { documentSearchText, employeeSearchText, itemSearchText } from '@/lib/search';
import { DOCUMENT_KIND_LABEL, documentLabel } from '@/lib/format';
import { BoxIcon, CloseIcon, CustodyIcon, SearchIcon, UserIcon } from '@/ui/icons';
import styles from './layout.module.css';

interface SearchApi {
  query: string;
  setQuery: (query: string) => void;
  active: boolean;
  setFocused: (focused: boolean) => void;
  input: RefObject<HTMLInputElement | null>;
  clear: () => void;
}

const SearchContext = createContext<SearchApi | null>(null);

export function SearchProvider({ children }: { children: ReactNode }) {
  const [query, setQuery] = useState('');
  const [focused, setFocused] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setFocused(true);
        input.current?.focus();
        input.current?.select();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const clear = useCallback(() => { setQuery(''); input.current?.blur(); }, []);
  const api = useMemo(() => ({ query, setQuery, active: focused || query.trim() !== '', setFocused, input, clear }), [query, focused, clear]);
  return <SearchContext.Provider value={api}>{children}</SearchContext.Provider>;
}

export function useSidebarSearch(): SearchApi {
  const api = useContext(SearchContext);
  if (!api) throw new Error('useSidebarSearch must be used inside SearchProvider');
  return api;
}

export function SearchBox() {
  const { query, setQuery, active, setFocused, input, clear } = useSidebarSearch();
  useEffect(() => { if (active && document.activeElement !== input.current) input.current?.focus(); }, [active, input]);
  return (
    <div className={styles.searchBox}>
      <button type="button" className={styles.searchIcon} onClick={() => { setFocused(true); input.current?.focus(); }} aria-label={t('Search all companies')} tabIndex={-1}><SearchIcon size={16} /></button>
      <input
        ref={input} value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('Search all companies')} aria-label={t('Search all companies')}
        onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') { e.preventDefault(); clear(); }
          if (e.key === 'Enter') document.querySelector<HTMLButtonElement>('[data-search-hit]')?.click();
          if (e.key === 'ArrowDown') { e.preventDefault(); document.querySelector<HTMLButtonElement>('[data-search-hit]')?.focus(); }
          if (e.key === 'ArrowUp') { e.preventDefault(); [...document.querySelectorAll<HTMLButtonElement>('[data-search-hit]')].at(-1)?.focus(); }
        }}
        autoComplete="off" spellCheck={false}
      />
      {query ? <button type="button" className={styles.searchClear} onClick={clear} aria-label={t('Clear the search')}><CloseIcon size={14} /></button> : <kbd>Ctrl K</kbd>}
    </div>
  );
}

interface Hit { kind: 'employee' | 'item' | 'custody'; id: string; title: string; sub: string }

const LIMIT = 30;
const pathOf = (hit: Hit): string => (hit.kind === 'employee' ? `/employees/${hit.id}` : hit.kind === 'item' ? `/items/${hit.id}` : `/acknowledgements/${hit.id}`);
const comma = (): string => (isArabic() ? '، ' : ', ');

function useEveryCompany(enabled: boolean) {
  const source = useDataSource();
  const { companies } = useCompany();
  return useQueries({
    queries: companies.flatMap((c) => [
      { queryKey: keys.employees(c.id), queryFn: () => source.employees.list(c.id), enabled },
      { queryKey: keys.items(c.id), queryFn: () => source.items.list(c.id), enabled },
      { queryKey: keys.custody(c.id), queryFn: () => source.custody.list(c.id), enabled },
      { queryKey: keys.assignments(c.id), queryFn: () => source.assignments.list(c.id), enabled },
    ]),
    combine: (results) => ({
      companies: companies.map((company, i) => ({
        company,
        employees: (results[i * 4]?.data ?? []) as Employee[],
        items: (results[i * 4 + 1]?.data ?? []) as Item[],
        custody: (results[i * 4 + 2]?.data ?? []) as CustodyForm[],
        assignments: (results[i * 4 + 3]?.data ?? []) as Assignment[],
      })),
      pending: results.some((r) => r.isPending && r.fetchStatus !== 'idle'),
    }),
  });
}

export function SearchResults() {
  const { query, clear, input } = useSidebarSearch();
  const navigate = useNavigate();
  const source = useDataSource();
  const { access, canSee } = useSession();
  const searching = query.trim() !== '';
  const every = useEveryCompany(searching);
  const unpaid = useQuery({ queryKey: keys.unpaidStock, queryFn: () => source.items.listUnpaid(), enabled: searching });
  const suppliers = useQuery({ queryKey: keys.suppliers, queryFn: () => source.suppliers.list(), enabled: searching });
  const unowned = useQuery({ queryKey: keys.itemsWithoutCompany, queryFn: () => source.items.listWithoutCompany(), enabled: searching });

  const hits = useMemo<Hit[]>(() => {
    if (!searching) return [];
    const out: Hit[] = [];
    const serialOf = (it: Item) => it.serial ?? (canSee('item.details') ? t('No serial') : '');
    const itemHit = (it: Item, where: string, also: string) => {
      if (matchesSearch(itemSearchText(it, also), query)) out.push({ kind: 'item', id: it.id, title: it.name, sub: [itemType(it.category), serialOf(it), where].filter(Boolean).join(comma()) });
    };
    const supplierName = new Map((suppliers.data ?? []).map((s) => [s.id, s.name]));
    for (const d of every.companies) {
      const holders = holderNames(d.assignments);
      for (const e of d.employees) {
        if (matchesSearch(employeeSearchText(e), query)) out.push({ kind: 'employee', id: e.id, title: e.name, sub: [localValue(e.position, e.positionAr) || e.positionAr || localValue(e.department), d.company.name].filter(Boolean).join(comma()) });
      }
      for (const it of d.items) itemHit(it, d.company.name, holders.get(it.id) ?? '');
      for (const f of d.custody) {
        if (matchesSearch(documentSearchText(f), query)) out.push({ kind: 'custody', id: f.id, title: documentLabel(f), sub: [t(DOCUMENT_KIND_LABEL[f.kind]), f.employeeName, d.company.name].join(comma()) });
      }
    }
    for (const it of unpaid.data ?? []) itemHit(it, t(UNPAID_STOCK), supplierName.get(it.supplierId ?? '') ?? '');
    for (const it of unowned.data ?? []) itemHit(it, t('No company'), '');
    return out.filter((hit) => canOpen(access, pathOf(hit)));
  }, [searching, query, every.companies, unpaid.data, unowned.data, suppliers.data, access, canSee]);

  if (!searching) return null;

  const go = (hit: Hit) => {
    clear();
    navigate(pathOf(hit));
  };
  const groups: Array<[Hit['kind'], string]> = [['employee', t('Employees')], ['item', t('Items')], ['custody', t('Documents')]];
  const Icon = { employee: UserIcon, item: BoxIcon, custody: CustodyIcon };
  const shown = hits.slice(0, LIMIT);

  return (
    <div className={styles.results} role="region" aria-label={t('Search results')}>
      {every.pending || unpaid.isLoading || unowned.isLoading ? <div className={styles.resultsNote}>{t('Searching every company…')}</div> : null}
      {!shown.length && !every.pending ? <div className={styles.resultsNote}>{t('Nothing matches in any company.')}</div> : null}
      {groups.map(([kind, label]) => {
        const list = shown.filter((h) => h.kind === kind);
        if (!list.length) return null;
        const I = Icon[kind];
        return (
          <div key={kind}>
            <div className={styles.resultsGroup}>{label}</div>
            {list.map((h) => (
              <button
                key={`${h.kind}-${h.id}`} type="button" className={styles.hit} data-search-hit="" onMouseDown={(e) => e.preventDefault()} onClick={() => go(h)}
                onKeyDown={(e) => {
                  const all = [...document.querySelectorAll<HTMLButtonElement>('[data-search-hit]')];
                  const at = all.indexOf(e.currentTarget);
                  if (e.key === 'ArrowDown') { e.preventDefault(); (all[at + 1] ?? input.current)?.focus(); }
                  if (e.key === 'ArrowUp') { e.preventDefault(); (all[at - 1] ?? input.current)?.focus(); }
                  if (e.key === 'Escape') clear();
                }}
              >
                <I size={15} /><span className={styles.hitText}><span className={styles.hitTitle}>{h.title}</span><span className={styles.hitSub}>{h.sub}</span></span>
              </button>
            ))}
          </div>
        );
      })}
      {hits.length > LIMIT ? <div className={styles.resultsNote}>{t('The first {limit} of {total} matches. Type more to narrow them.', { limit: LIMIT, total: hits.length })}</div> : null}
    </div>
  );
}
