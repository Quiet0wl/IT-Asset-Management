import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { useCompany } from '@/app/providers/CompanyProvider';
import { useDataSource } from '@/data/DataSourceContext';
import { isArabic } from '@/i18n/language';
import { num, t } from '@/i18n/translate';
import { tx } from '@/i18n/tx';
import { UNPAID_STOCK } from '@/lib/derive';
import { Button } from '@/ui/Button';
import { ConfirmDialog } from '@/ui/ConfirmDialog';
import { FileDrop } from '@/ui/FileDrop';
import { Table } from '@/ui/Table';
import { Panel, PanelBody } from '@/ui/blocks';
import { useToast } from '@/ui/Toast';
import { errorMessage } from '@/lib/errors';
import { downloadBlob } from '@/lib/download';
import { readWorkbook } from '@/lib/excel';
import { plural } from '@/lib/format';
import { openArchive, type Archive } from './archive';
import { parseWorkbook, type SheetName } from './parse';
import { buildPlan, NO_COMPANY, type ImportPlan } from './plan';
import { asOneImport } from '../import/batch';
import { groupSkipped, runImport, skippedRows, totalSteps, type ImportProgress, type ImportReport, type SkippedGroup } from './run';
import styles from '../settings.module.css';

const WORKBOOK_MAX = 30 * 1024 * 1024;
const ARCHIVE_MAX = 500 * 1024 * 1024;
const SHEETS: SheetName[] = ['Employees', 'Documents', 'Items'];
const EXAMPLES = 6;
const companyLabel = (company: string): string => (company === UNPAID_STOCK || company === NO_COMPANY ? t(company) : company);

export function FullImportPanel() {
  const source = useDataSource();
  const { companies } = useCompany();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [workbook, setWorkbook] = useState<File | null>(null);
  const [zip, setZip] = useState<File | null>(null);
  const [archive, setArchive] = useState<Archive | null>(null);
  const [sheets, setSheets] = useState<Awaited<ReturnType<typeof readWorkbook>> | null>(null);
  const [reading, setReading] = useState(false);
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [rerun, setRerun] = useState(false);

  const plan = useMemo<ImportPlan | null>(() => (sheets ? buildPlan(parseWorkbook(sheets), companies, archive?.entries ?? []) : null), [sheets, companies, archive]);
  const running = progress !== null && !report;
  const fatal = plan?.problems.filter((p) => p.row === 0 && p.what === p.sheet) ?? [];
  const steps = plan ? totalSteps(plan) : 0;

  const pickWorkbook = async (file: File | null) => {
    setWorkbook(file); setSheets(null); setReport(null); setProgress(null);
    if (!file) return;
    setReading(true);
    try {
      setSheets(await readWorkbook(file));
    } catch (err) {
      toast.error(t('The workbook could not be read: {error}', { error: errorMessage(err) }));
    } finally {
      setReading(false);
    }
  };
  const pickZip = async (file: File | null) => {
    setZip(file); setArchive(null); setReport(null); setProgress(null);
    if (!file) return;
    setReading(true);
    try {
      setArchive(await openArchive(file));
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setReading(false);
    }
  };

  const start = async () => {
    if (!plan) return;
    setReport(null);
    setProgress({ done: 0, total: steps, label: t('Starting') });
    try {
      setReport(await asOneImport(source.imports, () => runImport(plan, archive, source.imports, setProgress)));
    } catch (err) {
      toast.error(errorMessage(err));
      setProgress(null);
    } finally {
      await queryClient.invalidateQueries();
    }
  };

  const sampleFiles = source.imports.sampleFiles;
  const downloadSamples = async () => {
    if (!sampleFiles) return;
    try {
      const files = await sampleFiles();
      downloadBlob(files.workbook, files.workbook.name);
      downloadBlob(files.archive, files.archive.name);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const totals = plan?.summary.reduce((t, s) => ({
    employees: t.employees + s.employees, signedDocuments: t.signedDocuments + s.signedDocuments, pendingDocuments: t.pendingDocuments + s.pendingDocuments,
    assigned: t.assigned + s.assigned, noDocument: t.noDocument + s.noDocument, onHold: t.onHold + s.onHold, inStock: t.inStock + s.inStock,
  }), { employees: 0, signedDocuments: 0, pendingDocuments: 0, assigned: 0, noDocument: 0, onHold: 0, inStock: 0 });
  const problemGroups = plan ? groupSkipped(plan.problems.map((p) => ({ what: p.row ? t('{sheet} row {row}: {what}', { sheet: p.sheet, row: p.row, what: p.what }) : `${p.sheet}: ${p.what}`, reason: p.reason, rows: 1 }))) : [];

  return (
    <>
      <Panel title={t('1. Choose the two files')}>
        <PanelBody>
          <div className={styles.fileGrid}>
            <div><div className={styles.fileLabel}>{t('Workbook (sheets Employees, Items, Documents)')}</div><FileDrop file={workbook} onChange={(f) => void pickWorkbook(f)} accept=".xlsx" hint={t('Excel workbook, .xlsx')} maxBytes={WORKBOOK_MAX} onReject={(m) => toast.error(m)} /></div>
            <div><div className={styles.fileLabel}>{t('Signed PDFs (one .zip, any folders inside)')}</div><FileDrop file={zip} onChange={(f) => void pickZip(f)} accept=".zip" hint={t('Zip archive of the signed copies')} maxBytes={ARCHIVE_MAX} onReject={(m) => toast.error(m)} /></div>
          </div>
          <p className="muted" style={{ marginTop: 12 }}>
            {t('Employees are matched by personnel number within their company, items by serial number, signed documents by file name, so the import can be run again or continued after a stop without creating anything twice.')}
            {sampleFiles ? <> <Button size="sm" variant="ghost" onClick={() => void downloadSamples()}>{t('Download sample files')}</Button></> : null}
          </p>
          {reading ? <p className="muted">{t('Reading…')}</p> : null}
        </PanelBody>
      </Panel>

      {plan && fatal.length ? (
        <Panel title={t('The workbook cannot be imported')}><PanelBody><ul className={styles.reasons}>{fatal.map((p) => <li key={p.reason} className={styles.missing}>{p.reason}</li>)}</ul></PanelBody></Panel>
      ) : null}

      {plan && totals && !fatal.length ? (
        <Panel
          title={t('2. Preview')}
          actions={!report ? <Button variant="primary" onClick={() => void start()} loading={running} disabled={!steps || (plan.signed.length > 0 && !archive)}>{t('Import')}</Button> : null}
        >
          <div className={styles.preview}>
            <Table compact>
              <thead><tr><th>{t('Company')}</th><th>{t('Employees')}</th><th>{t('Signed documents')}</th><th>{t('Old forms to sign')}</th><th>{t('Items assigned')}</th><th>{t('Assigned, no acknowledgement')}</th><th>{t('Items on hold')}</th><th>{t('Items in stock')}</th></tr></thead>
              <tbody>
                {plan.summary.map((s) => <tr key={s.company}><td>{companyLabel(s.company)}</td><td>{num(s.employees)}</td><td>{num(s.signedDocuments)}</td><td>{num(s.pendingDocuments)}</td><td>{num(s.assigned)}</td><td>{num(s.noDocument)}</td><td>{num(s.onHold)}</td><td>{num(s.inStock)}</td></tr>)}
                <tr><td><b>{t('Total')}</b></td><td><b>{num(totals.employees)}</b></td><td><b>{num(totals.signedDocuments)}</b></td><td><b>{num(totals.pendingDocuments)}</b></td><td><b>{num(totals.assigned)}</b></td><td><b>{num(totals.noDocument)}</b></td><td><b>{num(totals.onHold)}</b></td><td><b>{num(totals.inStock)}</b></td></tr>
              </tbody>
            </Table>
          </div>
          <PanelBody>
            {!zip && plan.problems.some((p) => p.reason === t('The PDF was not found in the zip.')) ? <p className={styles.missing}>{t('Choose the zip of signed PDFs: without it no signed document, and no item assigned under one, can be imported.')}</p> : null}
            {plan.unusedFiles ? <p className="muted">{plan.unusedFiles === 1
              ? t('{count} in the zip is not named by any row and will be ignored.', { count: plural(plan.unusedFiles, 'PDF') })
              : t('{count} in the zip are not named by any row and will be ignored.', { count: plural(plan.unusedFiles, 'PDF') })}</p> : null}
            {problemGroups.length ? <>
              <p><b>{t('{rows} will be left out:', { rows: plural(plan.problems.length, 'row') })}</b></p>
              <SkippedList groups={problemGroups} />
            </> : <p className="muted">{t('Every row can be imported.')}</p>}
          </PanelBody>
        </Panel>
      ) : null}

      {progress && !report ? (
        <Panel title={t('3. Importing')}>
          <PanelBody>
            <progress className={styles.progress} value={progress.done} max={Math.max(progress.total, 1)} aria-label={t('Import progress')} />
            <p className="muted">{t('{done} of {total}: {label}. Keep this page open.', { done: progress.done, total: progress.total, label: progress.label })}</p>
          </PanelBody>
        </Panel>
      ) : null}

      {report ? (
        <Panel title={t('3. Result')} actions={<Button size="sm" onClick={() => setRerun(true)}>{t('Run again')}</Button>}>
          <div className={styles.preview}>
            <Table compact>
              <thead><tr><th>{t('Sheet')}</th><th>{t('Created')}</th><th>{t('Of them assigned, no acknowledgement')}</th><th>{t('Updated')}</th><th>{t('Skipped')}</th></tr></thead>
              <tbody>{SHEETS.map((sheet) => <tr key={sheet}><td>{t(sheet)}</td><td>{num(report[sheet].created)}</td><td>{sheet === 'Items' ? num(report[sheet].noDocument) : <span className="muted">—</span>}</td><td>{num(report[sheet].updated)}</td><td>{num(skippedRows(report[sheet].skipped))}</td></tr>)}</tbody>
            </Table>
          </div>
          <PanelBody>
            {SHEETS.map((sheet) => (report[sheet].skipped.length ? <div key={sheet}><p><b>{t('{sheet}: why rows were skipped', { sheet: t(sheet) })}</b></p><SkippedList groups={groupSkipped(report[sheet].skipped)} /></div> : null))}
            <p className="muted">{tx('Acknowledgements on the old form that still need a signature were created as drafts: open each one to generate its form. {link}.', { link: <Link to="/acknowledgements">{t('Open the documents')}</Link> })}</p>
          </PanelBody>
        </Panel>
      ) : null}
      <ConfirmDialog open={rerun} title={t('Run the import again')} message={t('The same two files are imported again. What is already in the site is matched and not created twice; rows that failed are tried again.')}
        confirmLabel={t('Run again')} onConfirm={async () => { setRerun(false); await start(); }} onClose={() => setRerun(false)} />
    </>
  );
}

function SkippedList({ groups }: { groups: SkippedGroup[] }) {
  return (
    <ul className={styles.reasons}>
      {groups.map((g) => (
        <li key={g.reason}>
          <span className={styles.reason}>{g.reason}</span> <span className="muted">({num(g.rows)})</span>
          <div className={styles.reasonItems}>{g.items.slice(0, EXAMPLES).join(isArabic() ? '؛ ' : '; ')}{g.items.length > EXAMPLES ? t('; and {count} more', { count: g.items.length - EXAMPLES }) : ''}</div>
        </li>
      ))}
    </ul>
  );
}
