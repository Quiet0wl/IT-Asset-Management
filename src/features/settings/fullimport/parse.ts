import type { AckCondition, EmployeeInput, ItemInput } from '@/data/types';
import type { SheetRow } from '@/lib/excel';
import { t } from '@/i18n/translate';
import { isValidDate } from '@/lib/dates';
import { ratingFromModel } from '@/lib/rating';

export type SheetName = 'Employees' | 'Items' | 'Documents';
export type ItemStatusText = 'assigned' | 'assigned_no_document' | 'on_hold' | 'in_stock' | 'unpaid_stock';

export interface Problem {
  sheet: SheetName;
  row: number;
  what: string;
  reason: string;
}

export interface EmployeeRow { row: number; company: string; input: EmployeeInput }
export interface DocumentRow { row: number; file: string; company: string; employeeNumber: string; date: string }
export interface ItemRow {
  row: number;
  company: string;
  status: ItemStatusText;
  employeeNumber: string;
  document: string;
  date: string;
  supplier: string;
  input: ItemInput;
  ackCondition: AckCondition;
}

export interface ParsedWorkbook {
  employees: EmployeeRow[];
  documents: DocumentRow[];
  items: ItemRow[];
  problems: Problem[];
}

export const SHEET_COLUMNS: Record<SheetName, string[]> = {
  Employees: ['Personnel number', 'Worker', 'Company', 'Email address', 'Phone', 'Number', 'Position description', 'Position description arabic', 'Position department no', 'Position department', 'Job', 'Employment start date', 'Manager name'],
  Items: ['Company', 'Serial', 'Category', 'Type', 'Brand', 'Model', 'Color', 'Condition', 'Rating', 'Status', 'Personnel number', 'Signed document', 'Date', 'Notes', 'Supplier'],
  Documents: ['Signed document', 'Company', 'Personnel number', 'Date'],
};

const OPTIONAL_COLUMNS = new Set(['Supplier']);

const norm = (value: string): string => value.trim().toLowerCase().replace(/\s+/g, ' ');
const STATUS: Record<string, ItemStatusText> = { assigned: 'assigned', 'assigned (no document)': 'assigned_no_document', 'on hold (legacy)': 'on_hold', 'in stock': 'in_stock', 'unpaid stock': 'unpaid_stock' };
const ACK_CONDITION: Record<string, AckCondition> = { new: 'new', used: 'used' };

function records(sheets: Record<string, SheetRow[]>, name: SheetName, problems: Problem[]): Array<{ row: number; get: (column: string) => string }> {
  const sheet = Object.entries(sheets).find(([title]) => norm(title) === norm(name))?.[1];
  if (!sheet?.length) { problems.push({ sheet: name, row: 0, what: name, reason: t('The workbook has no sheet named {sheet}.', { sheet: name }) }); return []; }
  const header = (sheet[0] ?? []).map(norm);
  const missing = SHEET_COLUMNS[name].filter((column) => !OPTIONAL_COLUMNS.has(column) && !header.includes(norm(column)));
  if (missing.length) { problems.push({ sheet: name, row: 0, what: name, reason: t('The {sheet} sheet has no column named {columns}.', { sheet: name, columns: missing.join(', ') }) }); return []; }
  const index = new Map(SHEET_COLUMNS[name].map((column) => [column, header.indexOf(norm(column))]));
  return sheet.slice(1).flatMap((cells, i) => (cells.some((c) => c.trim()) ? [{ row: i + 2, get: (column: string) => (cells[index.get(column) ?? -1] ?? '').trim() }] : []));
}

export function parseWorkbook(sheets: Record<string, SheetRow[]>): ParsedWorkbook {
  const problems: Problem[] = [];

  const employees: EmployeeRow[] = [];
  for (const { row, get } of records(sheets, 'Employees', problems)) {
    const employeeNumber = get('Personnel number');
    const name = get('Worker');
    const joined = get('Employment start date');
    if (!employeeNumber || !name) { problems.push({ sheet: 'Employees', row, what: name || employeeNumber || t('Empty row'), reason: t('Personnel number and Worker are both required.') }); continue; }
    if (joined && !isValidDate(joined)) { problems.push({ sheet: 'Employees', row, what: name, reason: t('Employment start date "{value}" is not a date (YYYY-MM-DD).', { value: joined }) }); continue; }
    employees.push({
      row, company: get('Company'),
      input: {
        employeeNumber, name, email: get('Email address'), phone: get('Phone'), nationalId: get('Number'), position: get('Position description'),
        positionAr: get('Position description arabic'), departmentNumber: get('Position department no'), department: get('Position department'),
        job: get('Job'), joinedOn: joined || null, managerName: get('Manager name'),
      },
    });
  }

  const documents: DocumentRow[] = [];
  for (const { row, get } of records(sheets, 'Documents', problems)) {
    const file = get('Signed document');
    const date = get('Date');
    if (!file) { problems.push({ sheet: 'Documents', row, what: t('Empty row'), reason: t('Signed document (the file name) is required.') }); continue; }
    if (!isValidDate(date)) { problems.push({ sheet: 'Documents', row, what: file, reason: t('Date "{value}" is not a date (YYYY-MM-DD).', { value: date }) }); continue; }
    documents.push({ row, file, company: get('Company'), employeeNumber: get('Personnel number'), date });
  }

  const items: ItemRow[] = [];
  for (const { row, get } of records(sheets, 'Items', problems)) {
    const type = get('Type');
    const what = [type, get('Model'), get('Serial')].filter(Boolean).join(' ') || t('Empty row');
    const fail = (reason: string) => { problems.push({ sheet: 'Items', row, what, reason }); };
    const category = norm(get('Category'));
    const status = STATUS[norm(get('Status'))];
    const unpaid = status === 'unpaid_stock';
    const supplier = get('Supplier');
    const ackCondition = unpaid ? 'new' : ACK_CONDITION[norm(get('Condition'))];
    const date = get('Date');
    if (!type) { fail(t('Type is required.')); continue; }
    if (category !== 'device' && category !== 'accessory') { fail(t('Category "{value}" is not Device or Accessory.', { value: get('Category') })); continue; }
    if (!status) { fail(t('Status "{value}" is not Assigned, Assigned (no document), On hold (legacy), In stock or Unpaid stock.', { value: get('Status') })); continue; }
    if (status === 'assigned_no_document' && get('Signed document')) { fail(t('An item with status Assigned (no document) must have an empty Signed document.')); continue; }
    if (unpaid && get('Company')) { fail(t('An Unpaid stock item must have an empty Company.')); continue; }
    if (unpaid && !supplier) { fail(t('An Unpaid stock item needs a Supplier.')); continue; }
    if (!ackCondition) { fail(t('Condition "{value}" is not New or Used.', { value: get('Condition') })); continue; }
    if (status !== 'in_stock' && !unpaid && !isValidDate(date)) { fail(t('Date "{value}" is not a date (YYYY-MM-DD).', { value: date })); continue; }
    items.push({
      row, company: get('Company'), status, employeeNumber: get('Personnel number'), document: get('Signed document'), date, supplier,
      ackCondition,
      input: {
        kind: category, category: type, name: get('Model') || type, brand: get('Brand'), model: get('Model'), serial: get('Serial') || null,
        specs: '', condition: unpaid ? 'new' : 'used', rating: importedRating(get('Model'), get('Brand'), type, get('Rating')), color: get('Color'), notes: get('Notes'),
      },
    });
  }

  return { employees, documents, items, problems };
}

function importedRating(model: string, brand: string, type: string, rating: string): string {
  return ratingFromModel({ name: model || type, brand, model }) ?? (rating.trim().toLowerCase() === 'trainee' ? '' : rating);
}
