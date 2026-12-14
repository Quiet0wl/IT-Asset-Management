import type { ImportApi } from '@/data/source';
import { t } from '@/i18n/translate';
import { errorMessage } from '@/lib/errors';
import type { Archive } from './archive';
import type { ImportPlan } from './plan';
import type { Problem, SheetName } from './parse';

export interface Skipped { what: string; reason: string; rows: number }
export interface SheetReport {
  created: number;
  updated: number;
  noDocument: number;
  skipped: Skipped[];
}
export type ImportReport = Record<SheetName, SheetReport>;
export interface ImportProgress { done: number; total: number; label: string }

const EMPLOYEE_BATCH = 100;

const fromProblems = (problems: Problem[], sheet: SheetName): Skipped[] =>
  problems.filter((p) => p.sheet === sheet).map((p) => ({ what: p.row ? t('Row {row}: {what}', { row: p.row, what: p.what }) : p.what, reason: p.reason, rows: 1 }));

export function totalSteps(plan: ImportPlan): number {
  return Math.ceil(plan.employees.length / EMPLOYEE_BATCH) + plan.signed.length + plan.pending.length + plan.unsigned.length + plan.stock.length;
}

export async function runImport(plan: ImportPlan, archive: Archive | null, source: ImportApi, onProgress: (progress: ImportProgress) => void): Promise<ImportReport> {
  const ALREADY = t('Already imported');
  const report: ImportReport = {
    Employees: { created: 0, updated: 0, noDocument: 0, skipped: fromProblems(plan.problems, 'Employees') },
    Documents: { created: 0, updated: 0, noDocument: 0, skipped: fromProblems(plan.problems, 'Documents') },
    Items: { created: 0, updated: 0, noDocument: 0, skipped: fromProblems(plan.problems, 'Items') },
  };
  const total = totalSteps(plan);
  let done = 0;
  const step = (label: string) => onProgress({ done: done++, total, label });

  for (let start = 0; start < plan.employees.length; start += EMPLOYEE_BATCH) {
    const batch = plan.employees.slice(start, start + EMPLOYEE_BATCH);
    step(t('Employees {from} to {to}', { from: start + 1, to: start + batch.length }));
    try {
      const result = await source.employees(batch);
      report.Employees.created += result.created;
      report.Employees.updated += result.updated;
      if (result.unchanged) report.Employees.skipped.push({ what: t('{count} employees', { count: result.unchanged }), reason: t('No change since the last import'), rows: result.unchanged });
    } catch (err) {
      report.Employees.skipped.push({ what: t('{count} employees ({number} onwards)', { count: batch.length, number: batch[0]?.input.employeeNumber ?? '' }), reason: errorMessage(err), rows: batch.length });
    }
  }

  for (const planned of [...plan.signed, ...plan.pending]) {
    step(planned.document.signed ? t('Signed document {name}', { name: planned.label }) : t('Acknowledgement on the old form for {name}', { name: planned.label }));
    try {
      const file = planned.archiveEntry ? archive?.read(planned.archiveEntry) ?? null : null;
      if (planned.document.signed && !file) throw new Error(t('The PDF could not be read from the zip.'));
      const result = await source.legacyDocument({ ...planned.document, file });
      if (result.formCreated) report.Documents.created++;
      else if (result.itemsLinked) report.Documents.updated++;
      else report.Documents.skipped.push({ what: planned.label, reason: ALREADY, rows: 1 });
      report.Items.created += result.itemsCreated;
      report.Items.updated += result.itemsLinked - result.itemsCreated;
      if (result.itemsExisting) report.Items.skipped.push({ what: t('{count} on {number}', { count: result.itemsExisting, number: result.number }), reason: ALREADY, rows: result.itemsExisting });
      for (const s of result.skipped) report.Items.skipped.push({ what: t('{item} on {number}', { item: s.item, number: result.number }), reason: s.reason, rows: 1 });
    } catch (err) {
      report.Documents.skipped.push({ what: planned.label, reason: errorMessage(err), rows: 1 });
      report.Items.skipped.push({ what: t('{count} items of {name}', { count: planned.document.items.length, name: planned.label }), reason: t('Their document was not imported'), rows: planned.document.items.length });
    }
  }

  for (const planned of plan.unsigned) {
    step(t('Item without an acknowledgement {name}', { name: planned.label }));
    try {
      const result = await source.assignedItem(planned.item);
      if (result.created) { report.Items.created++; report.Items.noDocument++; }
      else report.Items.skipped.push({ what: planned.label, reason: result.reason ? t('Left as it is: {reason}', { reason: result.reason }) : ALREADY, rows: 1 });
    } catch (err) {
      report.Items.skipped.push({ what: planned.label, reason: errorMessage(err), rows: 1 });
    }
  }

  for (const planned of plan.stock) {
    step(t('Stock item {name}', { name: planned.label }));
    try {
      const result = await source.stockItem(planned.item);
      if (result.created) report.Items.created++;
      else report.Items.skipped.push({ what: planned.label, reason: ALREADY, rows: 1 });
    } catch (err) {
      report.Items.skipped.push({ what: planned.label, reason: errorMessage(err), rows: 1 });
    }
  }

  onProgress({ done: total, total, label: t('Done') });
  return report;
}

export const skippedRows = (skipped: Skipped[]): number => skipped.reduce((n, s) => n + s.rows, 0);

export interface SkippedGroup { reason: string; rows: number; items: string[] }

export function groupSkipped(skipped: Skipped[]): SkippedGroup[] {
  const groups = new Map<string, SkippedGroup>();
  for (const s of skipped) {
    const group = groups.get(s.reason) ?? { reason: s.reason, rows: 0, items: [] };
    group.rows += s.rows;
    group.items.push(s.what);
    groups.set(s.reason, group);
  }
  return [...groups.values()].sort((a, b) => b.rows - a.rows);
}
