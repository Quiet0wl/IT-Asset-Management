import { useMemo } from 'react';
import { Link } from 'react-router';
import { Button } from '@/ui/Button';
import { SearchInput } from '@/ui/Input';
import { ColumnHead, FilterChips, useListFilters } from '@/ui/ListFilters';
import { Table, TableWrap, tableStyles } from '@/ui/Table';
import { Pager, usePaging } from '@/ui/Pager';
import { CompanyTag } from '@/layout/CompanyTag';
import { BilingualText } from '@/ui/BilingualText';
import { EmptyState, Toolbar, toolbarSearchClass } from '@/ui/blocks';
import { DownloadIcon } from '@/ui/icons';
import { useToast } from '@/ui/Toast';
import { errorMessage } from '@/lib/errors';
import { exportRows } from '@/lib/excel';
import { applyFilters, searchText, sortRows, type FilterColumn } from '@/lib/list-filters';
import { plural } from '@/lib/format';
import { t } from '@/i18n/translate';
import type { ReportColumn } from './rows';

function fixedOrder(order: readonly string[] | undefined, value: string): string | number {
  if (!order || !value) return value;
  const place = order.indexOf(value);
  return place < 0 ? order.length : place;
}

interface Props<T extends { id: string }> {
  title: string;
  heading: string;
  noun: string;
  nouns: string;
  columns: Array<ReportColumn<T>>;
  rows: T[];
  scope: string;
}

export function ReportTable<T extends { id: string }>({ title, heading, noun, nouns, columns, rows, scope }: Props<T>) {
  const toast = useToast();
  const filters = useListFilters(`reports:${title}`);
  const cell = (row: T, key: keyof T & string): string => String(row[key] ?? '');
  const shownColumns = useMemo(() => columns.filter((c) => !c.host), [columns]);
  const filterOf = useMemo(() => new Map(columns.filter((c) => c.filter).map((c): [string, FilterColumn<T>] => {
    const { show } = c;
    const labels = new Map(show ? rows.map((row): [string, string] => [cell(row, c.key), show(cell(row, c.key), row)]) : []);
    return [c.key, {
      key: c.key, label: t(c.label), value: (row) => cell(row, c.key), order: c.order,
      shown: show && ((value) => labels.get(value) ?? show(value)),
    }];
  })), [columns, rows]);
  const filterColumns = useMemo(() => [...filterOf.values()], [filterOf]);
  const filtersIn = (key: string): Array<FilterColumn<T>> => columns.filter((c) => c.filter && (c.key === key ? !c.host : c.host === key)).flatMap((c) => filterOf.get(c.key) ?? []);
  const shown = useMemo(
    () => sortRows(
      applyFilters(rows, filterColumns, filters.state, filters.search, (row) => searchText(...columns.map((c) => String(row[c.key] ?? '')), ...columns.map((c) => (c.show ? c.show(String(row[c.key] ?? ''), row) : '')))),
      filters.sort,
      Object.fromEntries(columns.map((c) => [c.key, (row: T) => {
        const value = String(row[c.key] ?? '');
        return c.sortsInOrder ? fixedOrder(c.order, value) : c.show && value ? c.show(value, row) : value;
      }])),
    ),
    [rows, filterColumns, filters.state, filters.search, filters.sort, columns],
  );
  const paging = usePaging(shown, 100, `${filters.search}:${JSON.stringify(filters.state)}`);

  const exportShown = async () => {
    try {
      await exportRows(shown.map((row) => Object.fromEntries(columns.filter((c) => c.exported !== false).map((c) => [c.label, cell(row, c.key)]))), title, `${title} ${scope} ${new Date().toISOString().slice(0, 10)}.xlsx`);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <>
      <Toolbar end={<Button variant="primary" icon={<DownloadIcon size={16} />} onClick={() => void exportShown()} disabled={!shown.length}>{t('Export to Excel')}</Button>}>
        <SearchInput className={toolbarSearchClass} placeholder={t('Search every column')} value={filters.search} onChange={(e) => filters.setSearch(e.target.value)} aria-label={t('Search the {report}', { report: heading.toLowerCase() })} />
      </Toolbar>
      <FilterChips columns={filterColumns} filters={filters} />
      <TableWrap foot={<><Pager paging={paging} noun={nouns} />{shown.length === rows.length ? null : <span>{t('{shown} of {total} match the search and filters', { shown: shown.length, total: plural(rows.length, noun) })}</span>}</>}>
        <Table compact>
          <thead><tr>{shownColumns.map((c) => <ColumnHead key={c.key} label={t(c.label)} sortKey={c.key} filters={filters} rows={rows} columns={filtersIn(c.key)} className={c.main ? tableStyles.main : undefined} />)}</tr></thead>
          <tbody>
            {!shown.length
              ? <tr><td colSpan={shownColumns.length}><EmptyState title={rows.length ? t('Nothing matches') : t('Nothing to report')}>{rows.length ? t('Clear the search or the filters.') : t('There are no rows for this choice of company.')}</EmptyState></td></tr>
              : paging.rows.map((row) => (
                <tr key={row.id}>
                  {shownColumns.map((c) => {
                    const text = cell(row, c.key);
                    const local = c.show ? c.show(text, row) : text;
                    const to = text ? c.link?.(row) : null;
                    return <td key={c.key} className={c.note ? tableStyles.note : c.nowrap ? tableStyles.nowrap : undefined}>{to ? <Link to={to}>{local}</Link> : c.company && text ? <CompanyTag name={local} /> : !text ? <span className="muted">—</span> : c.note ? local : <BilingualText text={local} />}</td>;
                  })}
                </tr>
              ))}
          </tbody>
        </Table>
      </TableWrap>
    </>
  );
}
