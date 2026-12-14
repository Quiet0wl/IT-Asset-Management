import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useScope } from '@/app/providers/CompanyProvider';
import { useSession } from '@/app/providers/SessionProvider';
import { useScopeLists } from '@/data/hooks';
import { CompanyTag, companyName } from '@/layout/CompanyTag';
import type { CustodyForm } from '@/data/types';
import { Button } from '@/ui/Button';
import { SearchInput } from '@/ui/Input';
import { ColumnHead, FilterChips, useListFilters } from '@/ui/ListFilters';
import { Pager, usePaging } from '@/ui/Pager';
import { Table, TableWrap, tableStyles } from '@/ui/Table';
import { EmptyState, ErrorBlock, Loading, PageHeader, Stat, Stats, Toolbar, toolbarSearchClass } from '@/ui/blocks';
import { DownloadIcon, UploadIcon } from '@/ui/icons';
import { formatDate } from '@/lib/dates';
import { isPendingDocument } from '@/lib/derive';
import { DOCUMENT_KIND_LABEL, DOCUMENT_KINDS, originLabel } from '@/lib/format';
import { applyFilters, sortRows, type FilterColumn } from '@/lib/list-filters';
import { documentSearchText } from '@/lib/search';
import { t, num } from '@/i18n/translate';
import { tx } from '@/i18n/tx';
import { DocumentStatus, documentStatusLabel } from './DocumentStatus';
import { UploadCustodyDialog } from './UploadCustodyDialog';
import { BulkLegacyDialog } from './BulkLegacyDialog';

export function CustodyPage() {
  const { all, company, companies } = useScope();
  const { canEdit } = useSession();
  const navigate = useNavigate();
  const lists = useScopeLists();
  const filters = useListFilters('acknowledgements');
  const [uploading, setUploading] = useState(false);
  const [bulk, setBulk] = useState(false);

  const numberOf = useMemo(() => { const m = new Map(lists.custody.map((f) => [f.id, f.number])); return (id: string) => m.get(id); }, [lists.custody]);
  const itemCount = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of lists.custodyItems) m.set(c.custodyFormId, (m.get(c.custodyFormId) ?? 0) + 1);
    return m;
  }, [lists.custodyItems]);

  const col = useMemo(() => ({
    company: { key: 'company', label: t('Company'), value: (f: CustodyForm) => companyName(companies, f.companyId) } as FilterColumn<CustodyForm>,
    kind: { key: 'kind', label: t('Kind'), value: (f: CustodyForm) => DOCUMENT_KIND_LABEL[f.kind], order: DOCUMENT_KINDS.map((k) => DOCUMENT_KIND_LABEL[k]) } as FilterColumn<CustodyForm>,
    employee: { key: 'employee', label: t('Employee'), value: (f: CustodyForm) => f.employeeName } as FilterColumn<CustodyForm>,
    year: { key: 'year', label: t('Year'), value: (f: CustodyForm) => f.issuedOn.slice(0, 4) } as FilterColumn<CustodyForm>,
    status: { key: 'status', label: t('Status'), value: documentStatusLabel } as FilterColumn<CustodyForm>,
    check: { key: 'check', label: t('To check'), value: (f: CustodyForm) => (f.needsReview ? 'Uploaded file to check' : ''), emptyLabel: t('Nothing to check') } as FilterColumn<CustodyForm>,
    origin: { key: 'origin', label: t('Made by'), value: originLabel } as FilterColumn<CustodyForm>,
  }), [companies]);
  const columns = useMemo(() => Object.values(col).filter((c) => all || c.key !== 'company'), [col, all]);
  const rows = useMemo(() => {
    const matching = applyFilters(lists.custody, columns, filters.state, filters.search, documentSearchText);
    if (!filters.sort) return [...matching].sort((a, b) => b.issuedOn.localeCompare(a.issuedOn) || b.createdAt.localeCompare(a.createdAt));
    return sortRows(matching, filters.sort, {
      company: (f) => companyName(companies, f.companyId), number: (f) => (f.number === 'N/A' ? '' : f.number), kind: (f) => t(DOCUMENT_KIND_LABEL[f.kind]), employee: (f) => f.employeeName, issued: (f) => f.issuedOn, items: (f) => itemCount.get(f.id) ?? 0, status: (f) => t(documentStatusLabel(f)),
    });
  }, [lists.custody, columns, filters.state, filters.search, filters.sort, itemCount, companies]);
  const paging = usePaging(rows, 50, `${all}:${filters.search}:${JSON.stringify(filters.state)}`);

  const waiting = lists.custody.filter(isPendingDocument).length;
  const signedCount = lists.custody.filter((f) => f.status === 'signed').length;
  const toCheck = lists.custody.filter((f) => f.needsReview).length;

  return (
    <>
      <PageHeader title={t('Acknowledgements')} />
      <Stats>
        <Stat value={lists.custody.length} label={all ? t('Documents of all companies') : t('Documents of {company}', { company: company.name })} tone="main" />
        <Stat value={signedCount} label={t('Signed')} />
        {waiting ? <Stat value={waiting} label={t('Waiting for a signed copy')} tone="warn" /> : null}
        {toCheck ? <Stat value={toCheck} label={t('Uploaded files to check')} tone="bad" /> : null}
      </Stats>
      <Toolbar end={canEdit('acknowledgements') ? <>
        <Button icon={<DownloadIcon size={16} />} onClick={() => setBulk(true)} title={t('Makes the old-form acknowledgements that wait for a signature and downloads them as one zip')}>{t('Unsigned forms as zip')}</Button>
        <Button variant="primary" icon={<UploadIcon size={16} />} onClick={() => setUploading(true)} disabled={all}
          title={all ? t('Choose a company in the menu first: the acknowledgement is for an employee of that company.') : t('Upload an acknowledgement that was made outside the site; its items are read and matched to the inventory')}>{t('Upload an acknowledgement')}</Button>
      </> : null}>
        <SearchInput className={toolbarSearchClass} placeholder={t('Search every field: number, employee, kind, date, notes…')} value={filters.search} onChange={(e) => filters.setSearch(e.target.value)} aria-label={t('Search documents')} />
      </Toolbar>
      <FilterChips columns={columns} filters={filters} />
      {lists.isPending ? <Loading /> : lists.error ? <ErrorBlock message={lists.error} onRetry={lists.refetch} /> : (
        <TableWrap foot={<>
          <Pager paging={paging} noun={t('documents')} />
          {rows.length === lists.custody.length ? null : <span>{t('{shown} of {total} match the search and filters', { shown: rows.length, total: lists.custody.length })}</span>}
        </>}>
          <Table>
            <thead><tr>
              {all ? <ColumnHead label={t('Company')} sortKey="company" filters={filters} rows={lists.custody} columns={[col.company]} /> : null}
              <ColumnHead label={t('Number')} sortKey="number" filters={filters} />
              <ColumnHead label={t('Kind')} sortKey="kind" filters={filters} rows={lists.custody} columns={[col.kind]} />
              <ColumnHead label={t('Employee')} sortKey="employee" filters={filters} rows={lists.custody} columns={[col.employee]} />
              <ColumnHead label={t('Issued')} sortKey="issued" filters={filters} rows={lists.custody} columns={[col.year]} />
              <ColumnHead label={t('Items')} sortKey="items" filters={filters} className={tableStyles.num} />
              <ColumnHead label={t('Status')} sortKey="status" filters={filters} rows={lists.custody} columns={[col.status, col.check, col.origin]} />
            </tr></thead>
            <tbody>
              {!rows.length ? <tr><td colSpan={all ? 7 : 6}><EmptyState title={lists.custody.length ? t('Nothing matches') : t('No documents yet')}>
                {lists.custody.length ? t('Clear the search or the filters.') : tx('Hand an item to an employee from their page, or upload an acknowledgement made outside the site. {link}.', { link: <Link to="/employees">{t('Go to employees')}</Link> })}
              </EmptyState></td></tr>
                : paging.rows.map((f) => (
                  <tr key={f.id} className={tableStyles.clickable} onClick={() => navigate(`/acknowledgements/${f.id}`)}>
                    {all ? <td><CompanyTag companyId={f.companyId} /></td> : null}
                    <td className={tableStyles.nowrap}><Link to={`/acknowledgements/${f.id}`} className={tableStyles.primaryLink} onClick={(e) => e.stopPropagation()}>{f.number}</Link></td>
                    <td className={tableStyles.nowrap}>{t(DOCUMENT_KIND_LABEL[f.kind])}</td>
                    <td>{f.employeeId ? <Link to={`/employees/${f.employeeId}`} onClick={(e) => e.stopPropagation()}>{f.employeeName}</Link> : f.employeeName}</td>
                    <td className={tableStyles.nowrap}>{formatDate(f.issuedOn)}</td>
                    <td className={tableStyles.num}>{num(itemCount.get(f.id) ?? 0)}</td>
                    <td><DocumentStatus form={f} lines={lists.custodyItems} numberOf={numberOf} /></td>
                  </tr>
                ))}
            </tbody>
          </Table>
        </TableWrap>
      )}
      {bulk ? <BulkLegacyDialog onClose={() => setBulk(false)} /> : null}
      {uploading ? <UploadCustodyDialog companyId={company.id} employees={lists.employees} items={lists.items} assignments={lists.assignments} onClose={() => setUploading(false)} /> : null}
    </>
  );
}
