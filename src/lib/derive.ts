import type { AcknowledgementKind, Assignment, CustodyForm, CustodyItem, DocumentKind, Employee, Item } from '@/data/types';
import { t } from '@/i18n/translate';

export const itemType = (item: Pick<Item, 'category' | 'name'>): string => item.category.trim() || item.name.trim();

export function typesInUse(items: Array<Pick<Item, 'category'>>): string[] {
  return [...new Set(items.map((it) => it.category.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

export const LEGACY_MAX_ITEMS = 5;
export const CURRENT_FORM_FROM = '2027-01-01';

export const acknowledgementKindOn = (issuedOn: string): AcknowledgementKind => (issuedOn < CURRENT_FORM_FROM ? 'legacy' : 'acknowledgement');

export function oldFormLimit(issuedOn: string, items: number): string | null {
  if (acknowledgementKindOn(issuedOn) !== 'legacy' || items <= LEGACY_MAX_ITEMS) return null;
  return t('An acknowledgement dated before 1 January 2027 is on the old form, which holds at most five items: this one would hold {items}. Split the items, or date it 1 January 2027 or later.', { items });
}

export const UNPAID_STOCK = 'Unpaid stock';
export const NEW_KEPT_DAYS = 7;

export const inUnpaidStock = (item: Pick<Item, 'companyId' | 'supplierId'>): boolean => item.companyId === null && item.supplierId !== null;
export const cameFromUnpaidStock = (item: Pick<Item, 'companyId' | 'supplierId'>): boolean => item.companyId !== null && item.supplierId !== null;

export const isAcknowledgementKind = (kind: DocumentKind): boolean => kind === 'acknowledgement' || kind === 'legacy';

export function openAssignments(assignments: Assignment[]): Assignment[] {
  return assignments.filter((a) => a.returnedOn === null);
}

export function heldWithoutDocument(assignments: Assignment[]): Set<string> {
  return new Set(openAssignments(assignments).filter((a) => a.custodyFormId === null).map((a) => a.itemId));
}

export function daysSince(iso: string, now = new Date()): number {
  const from = new Date(`${iso.slice(0, 10)}T00:00:00`);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.max(0, Math.round((today.getTime() - from.getTime()) / 86_400_000));
}

export function holderNames(assignments: Assignment[]): Map<string, string> {
  return new Map(openAssignments(assignments).map((a) => [a.itemId, a.employeeName]));
}

export function holderMap(assignments: Assignment[], employees: Employee[]): Map<string, Employee> {
  const byId = new Map(employees.map((e) => [e.id, e]));
  const out = new Map<string, Employee>();
  for (const a of openAssignments(assignments)) {
    const e = a.employeeId ? byId.get(a.employeeId) : undefined;
    if (e) out.set(a.itemId, e);
  }
  return out;
}

export function heldCountMap(assignments: Assignment[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const a of openAssignments(assignments)) if (a.employeeId) out.set(a.employeeId, (out.get(a.employeeId) ?? 0) + 1);
  return out;
}

export function itemsHeldBy(employeeId: string, assignments: Assignment[], items: Item[]): Item[] {
  const ids = new Set(openAssignments(assignments).filter((a) => a.employeeId === employeeId).map((a) => a.itemId));
  return items.filter((it) => ids.has(it.id));
}

export function transferredFrom(formId: string, assignments: Assignment[]): Map<string, Assignment> {
  const out = new Map<string, Assignment>();
  for (const current of openAssignments(assignments).filter((a) => a.custodyFormId === formId)) {
    const [last] = assignments.filter((a) => a.itemId === current.itemId && a.returnedOn !== null).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    if (last && last.returnReason === 'transfer' && last.returnedOn === current.assignedOn) out.set(current.itemId, last);
  }
  return out;
}

export const isImportedDocument = (f: CustodyForm): boolean => f.imported;

export const isPendingDocument = (f: CustodyForm): boolean => f.status === 'draft' || f.status === 'generated';

export const isTransferAcknowledgement = (f: CustodyForm): boolean => isAcknowledgementKind(f.kind) && f.linkedFormId !== null && f.fromCompanyId === null;
export const isCompanyTransfer = (f: CustodyForm): boolean => f.fromCompanyId !== null;

export type DocumentOutcome = 'closed' | 'partially_returned' | 'superseded' | null;

export function documentOutcome(form: CustodyForm, lines: CustodyItem[]): DocumentOutcome {
  if (!isAcknowledgementKind(form.kind) || form.status !== 'signed') return null;
  if (form.supersededByFormId) return 'superseded';
  const mine = lines.filter((l) => l.custodyFormId === form.id);
  if (!mine.length) return null;
  const released = mine.filter((l) => l.lineStatus === 'released').length;
  return released === mine.length ? 'closed' : released > 0 ? 'partially_returned' : null;
}

export interface EmployeeBlockers {
  onHold: number;
  pendingReturn: number;
  maintenance: number;
  companyTransfer: CustodyForm | null;
}

export function employeeBlockers(employeeId: string, held: Item[], forms: CustodyForm[]): EmployeeBlockers {
  return {
    onHold: held.filter((it) => it.status === 'on_hold').length,
    pendingReturn: held.filter((it) => it.status === 'pending_return').length,
    maintenance: held.filter((it) => it.status === 'maintenance' || it.status === 'temporary').length,
    companyTransfer: forms.find((f) => f.employeeId === employeeId && isCompanyTransfer(f) && isPendingDocument(f)) ?? null,
  };
}

export function pendingBlocker(b: EmployeeBlockers): string | null {
  if (b.onHold) return t('An acknowledgement is awaiting its signed copy. Upload it or cancel it first.');
  if (b.pendingReturn) return t('A return is pending. Upload its signed copy or cancel it first.');
  if (b.companyTransfer) return t('Company transfer {number} is pending. Upload its signed copy or cancel it first.', { number: b.companyTransfer.number });
  return null;
}

export function clearanceBlocker(b: EmployeeBlockers): string | null {
  return pendingBlocker(b) ?? (b.maintenance ? t('A device is in maintenance or a temporary device is with the employee. Settle it on the Maintenance page first.') : null);
}

export function itemActionBlocker(item: Item, companyTransfer: CustodyForm | null): string | null {
  if (companyTransfer) return t('Company transfer {number} is pending.', { number: companyTransfer.number });
  switch (item.status) {
    case 'assigned': return null;
    case 'on_hold': return t('Awaiting the signed acknowledgement. Upload it or cancel the acknowledgement first.');
    case 'pending_return': return t('A return is already pending for this item.');
    case 'in_stock': return t('Not held by anyone.');
    case 'maintenance': return t('In maintenance. Settle it on the Maintenance page first.');
    case 'damaged': return t('On the Damaged list.');
    case 'temporary': return t('A temporary device: return it to stock, or put it on an acknowledgement.');
    case 'retired': return t('Retired.');
  }
}
