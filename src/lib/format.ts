import type { AckCondition, Condition, CustodyForm, CustodyStatus, DocumentKind, EmployeeStatus, ItemKind, ItemStatus, LineStatus, LinkSource, MaintenanceList, ReturnReason } from '@/data/types';
import { ARABIC_LOCALE, getLanguage } from '@/i18n/language';
import { t, tn } from '@/i18n/translate';
import { formatDate } from './dates';
import { isImportedDocument } from './derive';

export const CONDITION_LABEL: Record<Condition, string> = { new: 'New', used: 'Used' };
export const ACK_CONDITION_LABEL: Record<AckCondition, string> = { new: 'New', used: 'Used' };
export const ITEM_STATUS_LABEL: Record<ItemStatus, string> = {
  in_stock: 'In stock', on_hold: 'On hold', assigned: 'Assigned', pending_return: 'Pending return', maintenance: 'Maintenance', damaged: 'Damaged', temporary: 'Temporary', retired: 'Retired',
};
export const ITEM_STATUSES: ItemStatus[] = ['in_stock', 'on_hold', 'assigned', 'pending_return', 'maintenance', 'damaged', 'temporary', 'retired'];
export const MAINTENANCE_LIST_LABEL: Record<MaintenanceList, string> = { repairable: 'Repairable', damaged: 'Damaged' };
export const ITEM_STATUS_HINT: Record<ItemStatus, string> = {
  in_stock: 'Free: can go on an acknowledgement.',
  on_hold: 'Handed over on an acknowledgement dated from 2027 whose signed copy is not uploaded yet.',
  assigned: 'With the employee.',
  pending_return: 'A return or clearance is generated but not signed yet.',
  maintenance: 'In maintenance, on the Repairable list.',
  damaged: 'On the Damaged list of the Maintenance page.',
  temporary: 'With an employee in place of a device in maintenance, with no acknowledgement.',
  retired: 'Written off.',
};
export const EMPLOYEE_STATUS_LABEL: Record<EmployeeStatus, string> = { active: 'Active', left: 'Inactive' };
export const CUSTODY_STATUS_LABEL: Record<CustodyStatus, string> = { draft: 'Draft', generated: 'Awaiting signature', signed: 'Signed', void: 'Cancelled' };
export const DOCUMENT_KIND_LABEL: Record<DocumentKind, string> = { acknowledgement: 'Acknowledgement', legacy: 'Acknowledgement', return: 'Return', clearance: 'Clearance' };
export const DOCUMENT_KINDS: DocumentKind[] = ['acknowledgement', 'legacy', 'return', 'clearance'];
export const ORIGIN_LABEL: Record<CustodyForm['origin'], string> = { generated: 'Made in the site', uploaded: 'Uploaded file' };
export const FROM_IMPORT = 'From import';
export const originLabel = (form: CustodyForm): string => (isImportedDocument(form) ? FROM_IMPORT : ORIGIN_LABEL[form.origin]);

export const documentRef = (number: string): string => (number === 'N/A' ? 'Document, no. N/A' : number);

export const LINE_STATUS_LABEL: Record<LineStatus, string> = { waiting: 'Waiting for the return', live: 'Held', released: 'Returned' };
export const RETURN_REASON_LABEL: Record<ReturnReason, string> = {
  manual: 'Returned', employee_left: 'Employee made inactive', transfer: 'Transferred', cancelled: 'Acknowledgement cancelled', clearance: 'Clearance', admin_delete: 'Employee deleted',
  damaged: 'Moved to the Damaged list', temporary_returned: 'Temporary device returned',
};
export const KIND_LABEL: Record<ItemKind, string> = { device: 'Device', accessory: 'Accessory' };
export const KIND_PLURAL: Record<ItemKind, string> = { device: 'Devices', accessory: 'Accessories' };
export const LINK_SOURCE_LABEL: Record<LinkSource, string> = {
  manual: 'Picked by hand',
  auto_serial: 'Linked by serial',
  auto_created: 'Created from the document',
  possible_match: 'Possible match, confirmed',
};

export const CONDITIONS: Condition[] = ['new', 'used'];
export const ACK_CONDITIONS: AckCondition[] = ['new', 'used'];

export const ackConditionOf = (condition: Condition): AckCondition => (condition === 'new' ? 'new' : 'used');

export const COST_CURRENCY = 'SAR';

export function formatCost(cost: number): string {
  return getLanguage() === 'ar'
    ? `${cost.toLocaleString(ARABIC_LOCALE, { maximumFractionDigits: 2 })} ${t(COST_CURRENCY)}`
    : `${cost.toLocaleString('en-GB', { maximumFractionDigits: 2 })} ${COST_CURRENCY}`;
}

export function documentLabel(form: Pick<CustodyForm, 'number' | 'kind' | 'issuedOn'>): string {
  return form.number === 'N/A' ? t('{kind} of {date}', { kind: t(DOCUMENT_KIND_LABEL[form.kind]), date: formatDate(form.issuedOn) }) : form.number;
}

export function itemLabel(item: { name: string; serial: string | null }): string {
  return item.serial ? `${item.name} (${item.serial})` : item.name;
}

export function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? '').join('');
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return tn(n, one, many);
}

export function humanize(key: string): string {
  const words = key.replace(/_/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
