import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useActiveCompany, useCompany } from '@/app/providers/CompanyProvider';
import { useSession } from '@/app/providers/SessionProvider';
import { useDataSource } from '@/data/DataSourceContext';
import { useAction } from '@/data/useAction';
import type { Company, ItemKind } from '@/data/types';
import { isArabic } from '@/i18n/language';
import { t } from '@/i18n/translate';
import { itemType } from '@/i18n/values';
import { Button } from '@/ui/Button';
import { FileDrop } from '@/ui/FileDrop';
import { Field } from '@/ui/Field';
import { Select } from '@/ui/Select';
import { Table } from '@/ui/Table';
import { EmptyState, Panel, PanelBody, Segmented } from '@/ui/blocks';
import { useToast } from '@/ui/Toast';
import { errorMessage } from '@/lib/errors';
import { readSheet, type SheetRow } from '@/lib/excel';
import { downloadBlob } from '@/lib/download';
import { plural } from '@/lib/format';
import { detectColumns, EMPLOYEE_COLUMNS, ITEM_COLUMNS, rowsToEmployees, rowsToItems, type EmployeeImportRow, type ImportKind } from './import/columns';
import { asOneImport } from './import/batch';
import { FullImportPanel } from './fullimport/FullImportPanel';
import styles from './settings.module.css';

const ACCEPT = '.xlsx,.xls,.csv';
const MAX_BYTES = 10 * 1024 * 1024;
const PREVIEW_ROWS = 8;
const listJoin = (parts: string[]): string => parts.join(isArabic() ? '، ' : ', ');

function matchCompany(companies: Company[], value: string): Company | undefined {
  const v = value.trim().toLowerCase();
  return v ? companies.find((c) => c.name.toLowerCase() === v || c.code.toLowerCase() === v) : undefined;
}

export function ImportPage() {
  const company = useActiveCompany();
  const { companies } = useCompany();
  const { isAdmin } = useSession();
  const source = useDataSource();
  const toast = useToast();
  const { run, busy } = useAction();
  const [params, setParams] = useSearchParams();
  const full = params.get('kind') === 'full';
  const kind: ImportKind = params.get('kind') === 'items' ? 'items' : 'employees';
  const [file, setFile] = useState<File | null>(null);
  const [rows, setRows] = useState<SheetRow[] | null>(null);
  const [map, setMap] = useState<Record<string, number>>({});
  const [defaultKind, setDefaultKind] = useState<ItemKind>('device');
  const [result, setResult] = useState<string | null>(null);
  const specs = kind === 'employees' ? EMPLOYEE_COLUMNS : ITEM_COLUMNS;
  const headers = rows?.[0] ?? [];
  const body = useMemo(() => (rows ? rows.slice(1).filter((r) => r.some((c) => c)) : []), [rows]);

  if (!isAdmin) return <EmptyState title={t('Administrators only')} />;

  const reset = () => { setFile(null); setRows(null); setMap({}); setResult(null); };
  const setKind = (k: ImportKind | 'full') => { setParams({ kind: k }); reset(); };

  const parse = async (picked: File | null) => {
    setFile(picked);
    setRows(null);
    setResult(null);
    if (!picked) return;
    try {
      const data = await readSheet(picked);
      if (data.length < 2) { toast.error(t('The file has no data rows under the header.')); return; }
      setRows(data);
      setMap(detectColumns(data[0] ?? [], specs));
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const hasCompanyColumn = kind === 'employees' && (map.company ?? -1) >= 0;
  const employeeRows = kind === 'employees' ? rowsToEmployees(body, map) : [];
  const targetOf = (r: EmployeeImportRow): Company | undefined => (hasCompanyColumn ? matchCompany(companies, r.company) : company);
  const placed = employeeRows.filter((r) => targetOf(r));
  const unplaced = employeeRows.filter((r) => !targetOf(r));
  const unknownCompanies = [...new Set(unplaced.map((r) => r.company.trim() || t('(blank)')))];

  const items = kind === 'items' ? rowsToItems(body, map, defaultKind) : [];
  const count = kind === 'employees' ? placed.length : items.length;
  const missingRequired = specs.filter((s) => s.required && (map[s.key] ?? -1) < 0);

  const confirm = async () => {
    if (kind === 'employees') {
      const groups = new Map<string, EmployeeImportRow[]>();
      for (const r of placed) { const id = targetOf(r)!.id; groups.set(id, [...(groups.get(id) ?? []), r]); }
      const outcome = await run(() => asOneImport(source.imports, async () => {
        const parts: string[] = [];
        for (const [companyId, group] of groups) {
          const created = await source.employees.createMany(companyId, group.map((r) => r.input));
          parts.push(t('{count} to {company}', { count: plural(created.length, 'employee'), company: companies.find((c) => c.id === companyId)?.name ?? t('company') }));
        }
        return parts;
      }), { success: t('{count} imported', { count: plural(placed.length, 'employee') }) });
      if (outcome) setResult(`${t('Added {list}.', { list: listJoin(outcome) })}${unplaced.length ? ` ${t('{rows} skipped: company not found.', { rows: plural(unplaced.length, 'row') })}` : ''}`);
      return;
    }
    const outcome = await run(() => asOneImport(source.imports, () => source.items.createMany(company.id, items.map((r) => r.input), 'import')), { success: t('{count} imported', { count: plural(items.length, 'item') }) });
    if (outcome) setResult(t('{count} added to {company}, all in stock. Hand them over through acknowledgements.', { count: plural(outcome.length, 'item'), company: company.name }));
  };

  const downloadTemplate = () => {
    const cols = kind === 'employees'
      ? [['Personnel number', 'Worker', 'Company', 'Email address', 'Phone', 'Number', 'Position description', 'DepartmentName', 'Employment start date', 'Manager name'],
        ['P-0101', 'Areej Al-Mutlaq', company.name, 's.qahtani@example.com', '0501234567', '1098765432', 'IT Manager', 'Information Technology', '2024-03-12', 'Waleed Al-Saif']]
      : [['Name', 'Kind', 'Brand', 'Model', 'Serial', 'Specification', 'Notes'], ['MacBook Pro 14', 'device', 'Apple', 'A2918', 'C02XK1R2JGH5', 'M3 Pro, 18 GB, 512 GB', '']];
    const csv = cols.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(',')).join('\n');
    downloadBlob(new Blob([`﻿${csv}`], { type: 'text/csv;charset=utf-8' }), `${kind}-template.csv`);
  };

  return (
    <div className={styles.steps}>
      <div className={styles.kindRow}>
        <Segmented label={t('What to import')} value={full ? 'full' : kind} onChange={setKind} options={[{ value: 'employees', label: t('Employees') }, { value: 'items', label: t('Items') }, { value: 'full', label: t('Full import') }]} />
        {full ? <span className="muted">{t('employees, items and their old signed acknowledgements, for every company at once')}</span> : <>
          <span className="muted">{kind === 'employees' ? t('into {company}, or into the company each row names', { company: company.name }) : t('into {company}', { company: company.name })}</span>
          <Button size="sm" variant="ghost" onClick={downloadTemplate}>{t('Download a CSV template')}</Button>
        </>}
      </div>

      {full ? <FullImportPanel /> : result ? (
        <Panel><PanelBody><div className={styles.result}>{result} <Link to={kind === 'employees' ? '/employees' : '/inventory'}>{t('Open the list')}</Link>.</div><div style={{ marginTop: 12 }}><Button size="sm" onClick={reset}>{t('Import another file')}</Button></div></PanelBody></Panel>
      ) : <>
        <Panel title={t('1. Choose a file')}>
          <PanelBody>
            <FileDrop file={file} onChange={(f) => void parse(f)} accept={ACCEPT} hint={t('Excel (.xlsx, .xls) or CSV, first sheet, headers in the first row')} maxBytes={MAX_BYTES} onReject={(m) => toast.error(m)} />
            {kind === 'employees' ? <p className="muted" style={{ marginTop: 10, fontSize: 13.5 }}>{t('The HR export works as it is: Personnel number, Worker, Company, Email address, Phone, Number, Position description, DepartmentName, Employment start date and Manager name are recognised. Other columns are ignored.')}</p> : null}
          </PanelBody>
        </Panel>
        {rows ? (
          <Panel title={t('2. Check the columns')} actions={<span className={styles.previewCount}>{t('{columns} columns, {rows} rows', { columns: headers.length, rows: body.length })}</span>}>
            <PanelBody>
              <div className={styles.mapping}>
                {specs.map((spec) => (
                  <Field key={spec.key} label={t(spec.label)} required={spec.required}>
                    {(id) => <Select id={id} value={String(map[spec.key] ?? -1)} onChange={(e) => setMap((m) => ({ ...m, [spec.key]: Number(e.target.value) }))}
                      options={[{ value: '-1', label: t('Not in the file') }, ...headers.map((h, i) => ({ value: String(i), label: h || t('Column {n}', { n: i + 1 }) }))]} />}
                  </Field>
                ))}
                {kind === 'items' && (map.kind ?? -1) < 0 ? (
                  <Field label={t('Rows without a kind are')} hint={t('Names that look like accessories are detected anyway.')}>{(id) => <Select id={id} value={defaultKind} onChange={(e) => setDefaultKind(e.target.value as ItemKind)} options={[{ value: 'device', label: t('Devices') }, { value: 'accessory', label: t('Accessories') }]} />}</Field>
                ) : null}
              </div>
              {missingRequired.length ? <p className={styles.missing} style={{ marginTop: 12 }}>{t('Map the required column: {columns}.', { columns: listJoin(missingRequired.map((s) => t(s.label))) })}</p> : null}
            </PanelBody>
          </Panel>
        ) : null}
        {rows && !missingRequired.length ? (
          <Panel title={t('3. Preview and import ({count} rows)', { count })} actions={<Button variant="primary" onClick={() => void confirm()} loading={busy} disabled={!count}>{t('Import {count}', { count: plural(count, kind === 'employees' ? 'employee' : 'item') })}</Button>}>
            <div className={styles.preview}>
              {kind === 'employees' ? (
                <Table compact>
                  <thead><tr><th>{t('Number')}</th><th>{t('Name')}</th><th>{t('Company')}</th><th>{t('Email')}</th><th>{t('Phone')}</th><th>{t('National ID')}</th><th>{t('Department')}</th><th>{t('Position')}</th><th>{t('Joined')}</th><th>{t('Manager')}</th></tr></thead>
                  <tbody>{employeeRows.slice(0, PREVIEW_ROWS).map((r, i) => {
                    const target = targetOf(r);
                    return <tr key={i}><td>{r.input.employeeNumber}</td><td>{r.input.name}</td><td>{target ? target.name : <span className={styles.missing}>{t('{company} (not found)', { company: r.company || t('(blank)') })}</span>}</td><td>{r.input.email}</td><td>{r.input.phone}</td><td>{r.input.nationalId}</td><td>{r.input.department}</td><td>{r.input.position}</td><td>{r.input.joinedOn ?? ''}</td><td>{r.input.managerName}</td></tr>;
                  })}</tbody>
                </Table>
              ) : (
                <Table compact>
                  <thead><tr><th>{t('Name')}</th><th>{t('Kind')}</th><th>{t('Brand')}</th><th>{t('Model')}</th><th>{t('Serial')}</th><th>{t('Specification')}</th></tr></thead>
                  <tbody>{items.slice(0, PREVIEW_ROWS).map((r, i) => <tr key={i}><td>{r.input.name}</td><td>{itemType(r.input.kind)}</td><td>{r.input.brand}</td><td>{r.input.model}</td><td>{r.input.serial ?? ''}</td><td>{r.input.specs}</td></tr>)}</tbody>
                </Table>
              )}
            </div>
            <PanelBody>
              <p className="muted">
                {(kind === 'employees' ? employeeRows.length : items.length) > PREVIEW_ROWS ? `${t('Showing {shown} of {total} rows.', { shown: PREVIEW_ROWS, total: kind === 'employees' ? employeeRows.length : items.length })} ` : ''}
                {kind === 'items'
                  ? t('Every item goes to stock in {company}; hand items over through acknowledgements. Serial numbers that already exist in {company} stop the import.', { company: company.name })
                  : `${t('Everyone is added as active.')} ${hasCompanyColumn ? t('Each row goes to the company named in the file.') : t('Everyone goes to {company}.', { company: company.name })}${unplaced.length ? ` ${t('{rows} will be skipped because the company was not found: {companies}.', { rows: plural(unplaced.length, 'row'), companies: listJoin(unknownCompanies) })}` : ''} ${t('Employee numbers that already exist in a company stop the import.')}`}
              </p>
            </PanelBody>
          </Panel>
        ) : null}
      </>}
    </div>
  );
}
