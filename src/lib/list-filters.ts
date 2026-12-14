import { t } from '@/i18n/translate';

export interface FilterColumn<T> {
  key: string;
  label: string;
  value: (row: T) => string;
  shown?: (value: string) => string;
  emptyLabel?: string;
  order?: readonly string[];
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export type FilterState = Record<string, string>;

export interface SortState { key: string; dir: 'asc' | 'desc' }

export function sortRows<T>(rows: readonly T[], sort: SortState | null, values: Record<string, (row: T) => string | number>): T[] {
  const value = sort ? values[sort.key] : undefined;
  if (!sort || !value) return [...rows];
  const sign = sort.dir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = value(a);
    const y = value(b);
    if (x === '' || y === '') return x === y ? 0 : x === '' ? 1 : -1;
    return sign * (typeof x === 'number' && typeof y === 'number' ? x - y : collator.compare(String(x), String(y)));
  });
}

export const NO_VALUE = '__none__';

export interface FilterOption { value: string; label: string }

export const filterLabel = <T>(column: FilterColumn<T>, value: string): string => (column.shown ?? t)(value);

export function filterOptions<T>(rows: readonly T[], column: FilterColumn<T>, selected = ''): FilterOption[] {
  const values = new Set<string>();
  let empty = false;
  for (const row of rows) {
    const value = column.value(row).trim();
    if (value) values.add(value); else empty = true;
  }
  const byLabel = new Map<string, string>();
  for (const value of selected && selected !== NO_VALUE ? [selected, ...values] : values) {
    const label = filterLabel(column, value);
    if (!byLabel.has(label)) byLabel.set(label, value);
  }
  const rank = (value: string) => { const i = column.order?.indexOf(value) ?? -1; return i < 0 ? Number.MAX_SAFE_INTEGER : i; };
  const sorted = [...byLabel].map(([label, value]) => ({ value, label })).sort((a, b) => rank(a.value) - rank(b.value) || collator.compare(a.label, b.label));
  return [
    { value: '', label: t('Any {column}', { column: t(column.label).toLowerCase() }) },
    ...sorted,
    ...(empty || selected === NO_VALUE ? [{ value: NO_VALUE, label: column.emptyLabel ?? t('No {column}', { column: t(column.label).toLowerCase() }) }] : []),
  ];
}

export function searchText(...parts: Array<string | number | null | undefined>): string {
  return parts.filter((p) => p !== null && p !== undefined && p !== '').join(' \n ').toLowerCase();
}

export function matchesSearch(text: string, search: string): boolean {
  return search.toLowerCase().split(/\s+/).filter(Boolean).every((word) => text.includes(word));
}

export function applyFilters<T>(rows: readonly T[], columns: ReadonlyArray<FilterColumn<T>>, state: FilterState, search: string, text: (row: T) => string): T[] {
  const chosen = columns.filter((c) => state[c.key]).map((column) => ({ column, value: state[column.key] ?? '', label: filterLabel(column, state[column.key] ?? '') }));
  const hasSearch = search.trim() !== '';
  return rows.filter((row) => chosen.every(({ column, value, label }) => {
    const own = column.value(row).trim();
    if (value === NO_VALUE) return own === '';
    return own !== '' && filterLabel(column, own) === label;
  }) && (!hasSearch || matchesSearch(text(row), search)));
}
