import type { EmployeeInput, ItemInput, ItemKind } from '@/data/types';
import type { SheetRow } from '@/lib/excel';

export type ImportKind = 'employees' | 'items';

export interface ColumnSpec {
  key: string;
  label: string;
  keywords: string[];
  required?: boolean;
}

export const EMPLOYEE_COLUMNS: ColumnSpec[] = [
  { key: 'name', label: 'Name', required: true, keywords: ['worker', 'english name', 'employee name', 'full name', 'name', 'employee', 'الاسم', 'اسم'] },
  { key: 'employeeNumber', label: 'Employee number', keywords: ['personnel number', 'employee number', 'employee no', 'staff number', 'emp no', 'personnel', 'الرقم الوظيفي'] },
  { key: 'company', label: 'Company', keywords: ['company', 'legal entity', 'entity', 'الشركة'] },
  { key: 'email', label: 'Email', keywords: ['email address', 'email', 'e-mail', 'mail', 'البريد'] },
  { key: 'phone', label: 'Phone', keywords: ['phone', 'mobile', 'contact', 'tel', 'الجوال', 'الهاتف', 'جوال'] },
  { key: 'nationalId', label: 'National ID', keywords: ['national id', 'id number', 'iqama', 'identity', 'number', 'id', 'الهوية', 'هوية'] },
  { key: 'department', label: 'Department', keywords: ['department', 'departmentname', 'dept', 'الادارة', 'الإدارة', 'القسم'] },
  { key: 'position', label: 'Position', keywords: ['position description', 'position', 'designation', 'job title', 'title', 'job', 'المسمى', 'الوظيفة'] },
  { key: 'joinedOn', label: 'Joined on', keywords: ['employment start date', 'joined', 'join date', 'joining', 'start date', 'hire', 'تاريخ'] },
  { key: 'managerName', label: 'Manager name', keywords: ['manager name', 'manager', 'line manager', 'reports to', 'المدير'] },
];

export const ITEM_COLUMNS: ColumnSpec[] = [
  { key: 'name', label: 'Name', required: true, keywords: ['item', 'device', 'name', 'item type', 'type', 'الجهاز', 'نوع'] },
  { key: 'kind', label: 'Device or accessory', keywords: ['kind', 'category', 'device/accessory'] },
  { key: 'category', label: 'Type', keywords: ['accessory type', 'accessory'] },
  { key: 'brand', label: 'Brand', keywords: ['brand', 'make', 'manufacturer', 'الماركة'] },
  { key: 'model', label: 'Model', keywords: ['model number', 'model', 'الموديل'] },
  { key: 'serial', label: 'Serial', keywords: ['serial number', 'serial no', 'serial', 's/n', 'sn', 'السيريال', 'الرقم التسلسلي'] },
  { key: 'specs', label: 'Specification', keywords: ['specification', 'specs', 'spec', 'processor', 'cpu', 'المواصفات'] },
  { key: 'notes', label: 'Notes', keywords: ['notes', 'note', 'remarks', 'comment', 'ملاحظات'] },
];

const normalise = (h: string) => h.toLowerCase().replace(/[_\-./\\]+/g, ' ').replace(/\s+/g, ' ').trim();

function headerScore(header: string, keywords: string[]): number {
  let best = 0;
  for (const kw of keywords) {
    const k = normalise(kw);
    let s = 0;
    if (header === k) s = 100 + Math.min(k.length, 25);
    else if (header.startsWith(`${k} `) || header.endsWith(` ${k}`)) s = 70 + Math.min(k.length, 25);
    else if (header.includes(k)) s = 40 + Math.min(k.length, 18);
    best = Math.max(best, s);
  }
  return best;
}

export function detectColumns(headers: string[], specs: ColumnSpec[]): Record<string, number> {
  const normalised = headers.map(normalise);
  const pairs: Array<{ key: string; idx: number; score: number }> = [];
  specs.forEach((spec) => normalised.forEach((h, idx) => {
    if (!h) return;
    const score = headerScore(h, spec.keywords);
    if (score >= 40) pairs.push({ key: spec.key, idx, score });
  }));
  pairs.sort((a, b) => b.score - a.score);
  const map: Record<string, number> = Object.fromEntries(specs.map((s) => [s.key, -1]));
  const used = new Set<number>();
  for (const p of pairs) {
    if (map[p.key] !== -1 || used.has(p.idx)) continue;
    map[p.key] = p.idx;
    used.add(p.idx);
  }
  return map;
}

const cell = (row: SheetRow, idx: number) => (idx >= 0 ? (row[idx] ?? '').trim() : '');
const JUNK = /^(total|totals|grand total|n\/a|-+|الاجمالي|الإجمالي|المجموع)$/i;

export function toIsoDate(value: string): string | null {
  if (!value) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10);
  const dmy = value.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})$/);
  if (dmy) {
    const year = dmy[3]!.length === 2 ? `20${dmy[3]}` : dmy[3]!;
    return `${year}-${dmy[2]!.padStart(2, '0')}-${dmy[1]!.padStart(2, '0')}`;
  }
  if (/^\d{4,6}$/.test(value)) {
    const d = new Date(Date.UTC(1899, 11, 30) + Number(value) * 86400000);
    return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
  }
  return null;
}

export interface EmployeeImportRow {
  input: EmployeeInput;
  company: string;
}

export function rowsToEmployees(rows: SheetRow[], map: Record<string, number>): EmployeeImportRow[] {
  const out: EmployeeImportRow[] = [];
  for (const row of rows) {
    const name = cell(row, map.name ?? -1);
    if (!name || JUNK.test(name)) continue;
    out.push({
      input: {
        name, employeeNumber: cell(row, map.employeeNumber ?? -1), email: cell(row, map.email ?? -1), phone: cell(row, map.phone ?? -1),
        nationalId: cell(row, map.nationalId ?? -1), department: cell(row, map.department ?? -1), position: cell(row, map.position ?? -1),
        managerName: cell(row, map.managerName ?? -1), joinedOn: toIsoDate(cell(row, map.joinedOn ?? -1)),
      },
      company: cell(row, map.company ?? -1),
    });
  }
  return out;
}

const ACCESSORY_WORDS = /mouse|keyboard|monitor|charger|adapter|dock|cable|hub|headset|webcam|bag|pencil|stand/i;

export interface ItemImportRow { input: ItemInput }

export function rowsToItems(rows: SheetRow[], map: Record<string, number>, defaultKind: ItemKind): ItemImportRow[] {
  const out: ItemImportRow[] = [];
  for (const row of rows) {
    const name = cell(row, map.name ?? -1);
    const serial = cell(row, map.serial ?? -1);
    if ((!name && !serial) || JUNK.test(name)) continue;
    const kindText = cell(row, map.kind ?? -1).toLowerCase();
    const kind: ItemKind = kindText ? (/access/.test(kindText) ? 'accessory' : 'device') : (map.kind === -1 && ACCESSORY_WORDS.test(name) ? 'accessory' : defaultKind);
    const category = cell(row, map.category ?? -1) || (kind === 'accessory' ? (name.match(ACCESSORY_WORDS)?.[0] ?? 'Other').replace(/^\w/, (c) => c.toUpperCase()) : '');
    out.push({
      input: {
        kind, category, name: name || `${cell(row, map.brand ?? -1)} ${cell(row, map.model ?? -1)}`.trim() || 'Device', brand: cell(row, map.brand ?? -1),
        model: cell(row, map.model ?? -1), serial: serial || null, specs: cell(row, map.specs ?? -1),
        condition: 'used',
        rating: '', color: '', notes: cell(row, map.notes ?? -1),
      },
    });
  }
  return out;
}
