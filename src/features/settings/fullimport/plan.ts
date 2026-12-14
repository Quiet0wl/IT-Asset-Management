import type { Company, ImportAssignedItem, ImportDocument, ImportEmployee, ImportItem, ImportStockItem } from '@/data/types';
import { t } from '@/i18n/translate';
import { LEGACY_MAX_ITEMS, UNPAID_STOCK } from '@/lib/derive';
import { serialKey } from '@/lib/serials';
import type { ItemRow, ParsedWorkbook, Problem } from './parse';

export interface PlannedDocument {
  label: string;
  document: Omit<ImportDocument, 'file'>;
  archiveEntry: string | null;
}

export interface PlannedStockItem { label: string; item: ImportStockItem }
export interface PlannedAssignedItem { label: string; item: ImportAssignedItem }

export interface CompanySummary {
  company: string;
  employees: number;
  signedDocuments: number;
  pendingDocuments: number;
  assigned: number;
  noDocument: number;
  onHold: number;
  inStock: number;
}

export interface ImportPlan {
  employees: ImportEmployee[];
  signed: PlannedDocument[];
  pending: PlannedDocument[];
  unsigned: PlannedAssignedItem[];
  stock: PlannedStockItem[];
  summary: CompanySummary[];
  problems: Problem[];
  unusedFiles: number;
}

export const NO_COMPANY = 'No company';
const baseName = (path: string): string => path.split(/[\\/]/).pop() ?? path;
const itemLabel = (row: ItemRow): string => [row.input.name, row.input.model, row.input.serial].filter(Boolean).join(' ');

function ordinals(): (scope: string, row: ItemRow) => number {
  const seen = new Map<string, number>();
  return (scope, row) => {
    if (row.input.serial) return 1;
    const key = `${scope}|${row.input.name}|${row.input.model}`.toLowerCase();
    const next = (seen.get(key) ?? 0) + 1;
    seen.set(key, next);
    return next;
  };
}

export function buildPlan(parsed: ParsedWorkbook, companies: Company[], archiveEntries: string[]): ImportPlan {
  const problems = [...parsed.problems];
  const fatal = problems.some((p) => p.row === 0);
  const companyOf = (name: string): Company | undefined => {
    const wanted = name.trim().toLowerCase();
    return wanted ? companies.find((c) => c.name.toLowerCase() === wanted || c.code.toLowerCase() === wanted) : undefined;
  };
  const entryByName = new Map<string, string>();
  for (const entry of archiveEntries) entryByName.set(baseName(entry).toLowerCase(), entry);
  const summaries = new Map<string, CompanySummary>();
  const summary = (company: string): CompanySummary => {
    let s = summaries.get(company);
    if (!s) { s = { company, employees: 0, signedDocuments: 0, pendingDocuments: 0, assigned: 0, noDocument: 0, onHold: 0, inStock: 0 }; summaries.set(company, s); }
    return s;
  };
  const plan: ImportPlan = { employees: [], signed: [], pending: [], unsigned: [], stock: [], summary: [], problems, unusedFiles: 0 };
  if (fatal) return plan;

  const employeeKeys = new Set<string>();
  for (const row of parsed.employees) {
    const company = companyOf(row.company);
    const key = `${company?.id}|${row.input.employeeNumber}`;
    if (!company) { problems.push({ sheet: 'Employees', row: row.row, what: row.input.name, reason: t('Company "{company}" was not found.', { company: row.company }) }); continue; }
    if (employeeKeys.has(key)) { problems.push({ sheet: 'Employees', row: row.row, what: row.input.name, reason: t('Personnel number {number} appears twice in {company}.', { number: row.input.employeeNumber, company: company.name }) }); continue; }
    employeeKeys.add(key);
    plan.employees.push({ companyId: company.id, input: row.input });
    summary(company.name).employees++;
  }

  const serials = new Set<string>();
  const usable: ItemRow[] = [];
  for (const row of parsed.items) {
    const key = serialKey(row.input.serial);
    if (key && serials.has(key)) { problems.push({ sheet: 'Items', row: row.row, what: itemLabel(row), reason: t('Serial {serial} appears more than once in the file.', { serial: row.input.serial ?? '' }) }); continue; }
    if (key) serials.add(key);
    usable.push(row);
  }
  const ordinal = ordinals();
  const held = (companyId: string, employeeNumber: string, date: string): string => `held|${companyId}|${employeeNumber}|${date}`;
  const line = (scope: string, row: ItemRow): ImportItem => ({ input: row.input, ackCondition: row.ackCondition, ordinal: ordinal(scope, row) });

  const used = new Set<string>();
  const signedByFile = new Map<string, PlannedDocument>();
  for (const row of parsed.documents) {
    const company = companyOf(row.company);
    const entry = entryByName.get(row.file.toLowerCase());
    const fail = (reason: string) => { problems.push({ sheet: 'Documents', row: row.row, what: row.file, reason }); };
    if (!company) { fail(t('Company "{company}" was not found.', { company: row.company })); continue; }
    if (!row.employeeNumber) { fail(t('Personnel number is required.')); continue; }
    if (signedByFile.has(row.file.toLowerCase())) { fail(t('This file name appears twice in the Documents sheet.')); continue; }
    if (!entry) { fail(t('The PDF was not found in the zip.')); continue; }
    used.add(entry);
    const planned: PlannedDocument = {
      label: row.file, archiveEntry: entry,
      document: { companyId: company.id, employeeNumber: row.employeeNumber, issuedOn: row.date, signed: true, sourceFile: row.file, items: [] },
    };
    signedByFile.set(row.file.toLowerCase(), planned);
    plan.signed.push(planned);
    summary(company.name).signedDocuments++;
  }
  plan.unusedFiles = archiveEntries.filter((entry) => /\.pdf$/i.test(entry) && !used.has(entry)).length;

  const pendingByKey = new Map<string, PlannedDocument>();
  for (const row of usable) {
    const fail = (reason: string) => { problems.push({ sheet: 'Items', row: row.row, what: itemLabel(row), reason }); };
    const company = companyOf(row.company);
    if (row.status === 'in_stock') {
      if (row.company && !company) { fail(t('Company "{company}" was not found.', { company: row.company })); continue; }
      plan.stock.push({ label: itemLabel(row), item: { companyId: company?.id ?? null, supplier: null, input: row.input, ordinal: ordinal(`stock|${company?.id ?? ''}`, row) } });
      summary(company?.name ?? NO_COMPANY).inStock++;
      continue;
    }
    if (row.status === 'unpaid_stock') {
      plan.stock.push({ label: itemLabel(row), item: { companyId: null, supplier: row.supplier, input: row.input, ordinal: ordinal(`unpaid|${row.supplier.toLowerCase()}`, row) } });
      summary(UNPAID_STOCK).inStock++;
      continue;
    }
    if (!company) { fail(row.company ? t('Company "{company}" was not found.', { company: row.company }) : t('An item that is held needs a company.')); continue; }
    if (!row.employeeNumber) { fail(t('Personnel number is required for an item that is held.')); continue; }

    if (row.status === 'assigned') {
      const planned = signedByFile.get(row.document.toLowerCase());
      if (!row.document) { fail(t('An Assigned item needs its signed document.')); continue; }
      if (!planned) { fail(t('Its signed document "{document}" is not imported (see the Documents sheet).', { document: row.document })); continue; }
      if (planned.document.companyId !== company.id || planned.document.employeeNumber !== row.employeeNumber) { fail(t('Its company or personnel number differs from the signed document’s row.')); continue; }
      planned.document.items.push(line(held(company.id, row.employeeNumber, planned.document.issuedOn), row));
      summary(company.name).assigned++;
      continue;
    }

    if (row.status === 'assigned_no_document') {
      plan.unsigned.push({
        label: itemLabel(row),
        item: { companyId: company.id, employeeNumber: row.employeeNumber, assignedOn: row.date, input: row.input, ordinal: ordinal(held(company.id, row.employeeNumber, row.date), row) },
      });
      summary(company.name).noDocument++;
      continue;
    }

    const key = `${company.id}|${row.employeeNumber}|${row.date}`;
    let planned = pendingByKey.get(key);
    if (!planned) {
      planned = { label: t('{number} on {date}', { number: row.employeeNumber, date: row.date }), archiveEntry: null, document: { companyId: company.id, employeeNumber: row.employeeNumber, issuedOn: row.date, signed: false, sourceFile: null, items: [] } };
      pendingByKey.set(key, planned);
    }
    planned.document.items.push(line(held(company.id, row.employeeNumber, row.date), row));
    summary(company.name).onHold++;
  }

  for (const planned of pendingByKey.values()) {
    const count = planned.document.items.length;
    const companyName = companies.find((c) => c.id === planned.document.companyId)?.name ?? '';
    if (count > LEGACY_MAX_ITEMS) {
      problems.push({ sheet: 'Items', row: 0, what: planned.label, reason: t('{count} items share this employee and date; an acknowledgement on the old form holds at most {max}. Change the dates to split them.', { count, max: LEGACY_MAX_ITEMS }) });
      summary(companyName).onHold -= count;
      continue;
    }
    plan.pending.push(planned);
    summary(companyName).pendingDocuments++;
  }

  const rank = (company: string): number => (company === NO_COMPANY ? 2 : company === UNPAID_STOCK ? 1 : 0);
  plan.summary = [...summaries.values()].sort((a, b) => rank(a.company) - rank(b.company) || a.company.localeCompare(b.company));
  return plan;
}
