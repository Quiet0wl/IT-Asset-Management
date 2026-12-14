import { useCallback, useMemo, type ReactNode } from 'react';
import { isArabic } from '@/i18n/language';
import { t } from '@/i18n/translate';
import { usePersistentState } from '@/lib/usePersistentState';
import { filterLabel, filterOptions, NO_VALUE, type FilterColumn, type FilterState, type SortState } from '@/lib/list-filters';
import { ChevronIcon, CloseIcon } from './icons';
import { Picker, type PickerOption } from './Picker';
import styles from './Table.module.css';

export interface ListFiltersApi {
  state: FilterState;
  search: string;
  setSearch: (search: string) => void;
  set: (key: string, value: string) => void;
  clear: () => void;
  active: boolean;
  sort: SortState | null;
  toggleSort: (key: string) => void;
}

export function useListFilters(pageKey?: string): ListFiltersApi {
  const [state, setState] = usePersistentState<FilterState>(pageKey && `${pageKey}:filters`, {});
  const [search, setSearch] = usePersistentState(pageKey && `${pageKey}:search`, '');
  const [sort, setSort] = usePersistentState<SortState | null>(pageKey && `${pageKey}:sort`, null);
  const set = useCallback((key: string, value: string) => setState((current) => {
    const next = { ...current };
    if (value) next[key] = value; else delete next[key];
    return next;
  }), []);
  const clear = useCallback(() => { setState({}); setSearch(''); }, []);
  const toggleSort = useCallback((key: string) => setSort((current) => (
    current?.key !== key ? { key, dir: 'asc' } : current.dir === 'asc' ? { key, dir: 'desc' } : null
  )), []);
  const active = search.trim() !== '' || Object.keys(state).length > 0;
  return useMemo(() => ({ state, search, setSearch, set, clear, active, sort, toggleSort }), [state, search, set, clear, active, sort, toggleSort]);
}

interface ColumnHeadProps<T> {
  label: ReactNode;
  filters: ListFiltersApi;
  sortKey?: string;
  columns?: ReadonlyArray<FilterColumn<T>>;
  rows?: readonly T[];
  className?: string;
}

const SEPARATOR = '\u0001';

function filterPickerOptions<T>(columns: ReadonlyArray<FilterColumn<T>>, rows: readonly T[], state: FilterState, filtered: boolean): PickerOption[] {
  const one = columns.length === 1;
  return [
    ...(one || !filtered ? [] : [{ value: '', label: t('Clear these filters') }]),
    ...columns.flatMap((column) => filterOptions(rows, column, state[column.key]).slice(one ? 0 : 1).map((o) => ({
      value: `${column.key}${SEPARATOR}${o.value}`,
      label: o.label,
      group: one ? undefined : t(column.label),
      selected: (state[column.key] ?? '') === o.value,
    }))),
  ];
}

export function ColumnHead<T>({ label, filters, sortKey, columns = [], rows = [], className }: ColumnHeadProps<T>) {
  const sorted = sortKey && filters.sort?.key === sortKey ? filters.sort.dir : null;
  const filtered = columns.some((c) => filters.state[c.key]);
  const text = typeof label === 'string' ? t(label) : t('column');
  const filterBy = t('Filter by {columns}', { columns: columns.map((c) => t(c.label).toLowerCase()).join(isArabic() ? '، ' : ', ') });
  return (
    <th className={className} aria-sort={sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : undefined}>
      <span className={styles.head}>
        {sortKey ? (
          <button type="button" className={styles.sortBtn} onClick={() => filters.toggleSort(sortKey)} title={t('Sort by {column}', { column: text.toLowerCase() })}>
            {label}{sorted ? <span className={styles.sortMark} aria-hidden>{sorted === 'asc' ? '▲' : '▼'}</span> : null}
          </button>
        ) : label}
        {columns.length ? (
          <Picker
            label={filterBy}
            options={filterPickerOptions(columns, rows, filters.state, filtered)}
            value=""
            onPick={(picked) => {
              const [key = '', value = ''] = picked.split(SEPARATOR);
              if (key) filters.set(key, value); else columns.forEach((c) => filters.set(c.key, ''));
            }}
            trigger={(props) => (
              <button type="button" className={[styles.filter, filtered ? styles.filterOn : ''].join(' ')} aria-label={filterBy} {...props}>
                <ChevronIcon size={14} />
              </button>
            )}
          />
        ) : null}
      </span>
    </th>
  );
}

export function FilterChips<T>({ columns, filters }: { columns: ReadonlyArray<FilterColumn<T>>; filters: ListFiltersApi }) {
  const chosen = columns.filter((c) => filters.state[c.key]);
  if (!chosen.length) return null;
  return (
    <div className={styles.chips} aria-label={t('Active filters')}>
      {chosen.map((column) => {
        const value = filters.state[column.key] ?? '';
        return (
          <span key={column.key} className={styles.chip}>
            {t(column.label)}: {value === NO_VALUE ? column.emptyLabel ?? t('None') : filterLabel(column, value)}
            <button type="button" aria-label={t('Remove the {column} filter', { column: t(column.label).toLowerCase() })} onClick={() => filters.set(column.key, '')}><CloseIcon size={12} /></button>
          </span>
        );
      })}
      <button type="button" className={styles.clearAll} onClick={filters.clear}>{t('Clear all')}</button>
    </div>
  );
}
