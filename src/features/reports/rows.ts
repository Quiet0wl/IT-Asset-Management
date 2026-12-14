import type { Assignment, Company, CustodyForm, CustodyItem, Employee, Item, Supplier } from '@/data/types';
import { formatDate } from '@/lib/dates';
import { inUnpaidStock, UNPAID_STOCK } from '@/lib/derive';
import { personnelOrder } from '@/lib/personnel';
import { CONDITIONS, CONDITION_LABEL, documentRef, ITEM_STATUSES, ITEM_STATUS_LABEL, KIND_LABEL } from '@/lib/format';
import { newestBestFirst, RATINGS } from '@/lib/rating';
import { t } from '@/i18n/translate';
import { itemType, localValue } from '@/i18n/values';

export interface ReportColumn<T> {
  key: keyof T & string;
  label: string;
  filter?: boolean;
  order?: readonly string[];
  sortsInOrder?: boolean;
  host?: keyof T & string;
  exported?: boolean;
  note?: boolean;
  main?: boolean;
  nowrap?: boolean;
  link?: (row: T) => string | null;
  company?: boolean;
  show?: (value: string, row?: T) => string;
}

export const NO_COMPANY = 'No company';

const companyShown = (value: string): string => (value === UNPAID_STOCK || value === NO_COMPANY ? t(value) : value);
const translated = (value: string): string => (value ? t(value) : value);

export interface CompanyData {
  company: Company;
  employees: Employee[];
  items: Item[];
  incoming: Item[];
  assignments: Assignment[];
  forms: CustodyForm[];
  lines: CustodyItem[];
}

export interface StockRow {
  id: string;
  company: string; kind: string; type: string; name: string; brand: string; model: string; serial: string; condition: string; rating: string; supplier: string; notes: string;
}

export const STOCK_COLUMNS: Array<ReportColumn<StockRow>> = [
  { key: 'company', label: 'Company', filter: true, company: true, show: companyShown },
  { key: 'kind', label: 'Kind', filter: true, host: 'type', show: translated },
  { key: 'type', label: 'Type', filter: true, show: itemType },
  { key: 'name', label: 'Name', main: true, link: (row) => `/items/${row.id}` },
  { key: 'model', label: 'Model', filter: true, host: 'name', exported: false },
  { key: 'brand', label: 'Brand', filter: true },
  { key: 'serial', label: 'Serial', nowrap: true },
  { key: 'condition', label: 'Condition', filter: true, order: CONDITIONS.map((c) => CONDITION_LABEL[c]), show: translated },
  { key: 'rating', label: 'Rating', filter: true, order: RATINGS, sortsInOrder: true, show: translated },
  { key: 'supplier', label: 'Supplier', filter: true },
  { key: 'notes', label: 'Notes', note: true },
];

export function stockRows(data: CompanyData[], unpaid: Item[], unowned: Item[], suppliers: Supplier[]): StockRow[] {
  const supplierName = new Map(suppliers.map((s) => [s.id, s.name]));
  const row = (company: string, it: Item): StockRow => ({
    id: it.id, company, kind: KIND_LABEL[it.kind], type: it.category, name: it.name, brand: it.brand, model: it.model, serial: it.serial ?? '',
    condition: CONDITION_LABEL[it.condition], rating: it.rating, supplier: inUnpaidStock(it) ? supplierName.get(it.supplierId ?? '') ?? '' : '', notes: it.notes,
  });
  const inStock = (company: string, items: Item[]) => items.filter((it) => it.status === 'in_stock').map((it) => ({ company, it }));
  return [
    ...data.flatMap((d) => inStock(d.company.name, d.items)),
    ...inStock(UNPAID_STOCK, unpaid),
    ...inStock(NO_COMPANY, unowned),
  ].sort((a, b) => newestBestFirst(a.it, b.it)).map(({ company, it }) => row(company, it));
}

export interface EmployeeRow {
  id: string;
  employeeId: string; itemId: string | null; documentId: string | null;
  positionAr: string; assignedOn: string;
  company: string; employeeNumber: string; name: string; position: string; department: string; manager: string;
  type: string; item: string; model: string; serial: string; state: string; since: string; document: string;
}

export const EMPLOYEE_COLUMNS: Array<ReportColumn<EmployeeRow>> = [
  { key: 'company', label: 'Company', filter: true, company: true, show: companyShown },
  { key: 'employeeNumber', label: 'Personnel number', nowrap: true },
  { key: 'name', label: 'Name', link: (row) => `/employees/${row.employeeId}` },
  { key: 'position', label: 'Position', filter: true, show: (value, row) => localValue(value, row?.positionAr) },
  { key: 'department', label: 'Department', filter: true, host: 'position', show: (value) => localValue(value) },
  { key: 'manager', label: 'Manager', filter: true, host: 'name' },
  { key: 'type', label: 'Type', filter: true, show: itemType },
  { key: 'item', label: 'Item', main: true, link: (row) => (row.itemId ? `/items/${row.itemId}` : null) },
  { key: 'model', label: 'Model', filter: true, host: 'item', exported: false },
  { key: 'serial', label: 'Serial', nowrap: true },
  { key: 'state', label: 'State', filter: true, order: ITEM_STATUSES.map((s) => ITEM_STATUS_LABEL[s]), show: translated },
  { key: 'since', label: 'Since', host: 'state', show: (value, row) => (row?.assignedOn ? formatDate(row.assignedOn) : value) },
  { key: 'document', label: 'Document', filter: true, show: translated, link: (row) => (row.documentId ? `/acknowledgements/${row.documentId}` : null) },
];

export function employeeRows(data: CompanyData[]): EmployeeRow[] {
  return data.flatMap((d) => {
    const itemById = new Map([...d.items, ...d.incoming].map((it) => [it.id, it]));
    const formById = new Map(d.forms.map((f) => [f.id, f]));
    const documentOf = (a: Assignment): string => {
      const form = a.custodyFormId ? formById.get(a.custodyFormId) : undefined;
      return form ? documentRef(form.number) : '';
    };
    const active = d.employees.filter((e) => e.status === 'active').sort((a, b) => personnelOrder(a.employeeNumber).localeCompare(personnelOrder(b.employeeNumber)) || a.name.localeCompare(b.name));
    return active.flatMap((e): EmployeeRow[] => {
      const person = { employeeId: e.id, company: d.company.name, employeeNumber: e.employeeNumber, name: e.name, position: e.position, positionAr: e.positionAr ?? '', department: e.department, manager: e.managerName };
      const held = d.assignments.filter((a) => a.employeeId === e.id && a.returnedOn === null).sort((a, b) => a.assignedOn.localeCompare(b.assignedOn));
      const rows = held.flatMap((a) => {
        const it = itemById.get(a.itemId);
        return it ? [{
          ...person, id: `${e.id}:${it.id}`, itemId: it.id, documentId: a.custodyFormId && formById.has(a.custodyFormId) ? a.custodyFormId : null, type: it.category, item: it.name, model: it.model, serial: it.serial ?? '', state: ITEM_STATUS_LABEL[it.status],
          since: formatDate(a.assignedOn, 'en'), assignedOn: a.assignedOn, document: documentOf(a),
        }] : [];
      });
      return rows.length ? rows : [{ ...person, id: e.id, itemId: null, documentId: null, type: '', item: '', model: '', serial: '', state: '', since: '', assignedOn: '', document: '' }];
    });
  });
}
