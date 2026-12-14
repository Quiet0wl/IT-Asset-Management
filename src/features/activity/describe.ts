import type { ActivityEntry, Condition, ItemStatus } from '@/data/types';
import { isArabic } from '@/i18n/language';
import { t } from '@/i18n/translate';
import { ROLE_LABEL } from '@/lib/access';
import { formatDate } from '@/lib/dates';
import { UNPAID_STOCK } from '@/lib/derive';
import { CONDITION_LABEL, CUSTODY_STATUS_LABEL, DOCUMENT_KIND_LABEL, EMPLOYEE_STATUS_LABEL, ITEM_STATUS_LABEL, KIND_LABEL, LINE_STATUS_LABEL, MAINTENANCE_LIST_LABEL, formatCost, humanize, plural } from '@/lib/format';
import { RATINGS } from '@/lib/rating';
import { KIND_LABEL as COMPANY_DOCUMENT_LABEL } from '@/features/files/match';

const ENTITY_NOUN: Record<string, string> = {
  employee: 'employee', item: 'item', custody_form: 'document', company: 'company', profile: 'user', supplier: 'supplier', import: 'import', sync: 'sync',
  company_document: 'company document',
};

export function entityPath(entry: Pick<ActivityEntry, 'entityType' | 'entityId'>): string | null {
  if (!entry.entityId) return null;
  switch (entry.entityType) {
    case 'employee': return `/employees/${entry.entityId}`;
    case 'item': return `/items/${entry.entityId}`;
    case 'custody_form': return `/acknowledgements/${entry.entityId}`;
    case 'company': return '/settings/companies';
    case 'company_document': return '/settings/company-documents';
    case 'profile': return '/settings/users';
    case 'supplier': return '/settings/suppliers';
    default: return null;
  }
}

export const isCompanyField = (key: string): boolean => key === 'company_id' || key === 'companyId';
const FIELD_LABEL: Record<string, string> = {
  employee_number: 'Personnel number', left_on: 'Inactive from', joined_on: 'Joined on', issued_on: 'Issue date', signed_on: 'Signature date',
  must_change_password: 'Must change password', display_name: 'Name', national_id: 'National ID', position_ar: 'Position (Arabic)', manager_name: 'Manager',
  needs_review: 'To check', legal_name: 'Legal name', category: 'Type', specs: 'Specification', color: 'Colour', supplier_id: 'Supplier',
};
const snake = (key: string): string => key.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
export const fieldLabel = (key: string): string => t(isCompanyField(key) ? 'Company' : FIELD_LABEL[snake(key)] ?? humanize(snake(key)));

const VALUE_LABEL: Record<string, Record<string, string>> = {
  status: { ...ITEM_STATUS_LABEL, ...EMPLOYEE_STATUS_LABEL, ...CUSTODY_STATUS_LABEL },
  condition: CONDITION_LABEL,
  kind: { ...KIND_LABEL, ...DOCUMENT_KIND_LABEL },
  role: ROLE_LABEL,
  source: { manual: 'Added by hand', import: 'Import', intake: 'Uploaded acknowledgement' },
  origin: { generated: 'Made in the site', uploaded: 'Uploaded file' },
};
const ARABIC_VALUE_LABEL: Record<string, Record<string, string>> = {
  list: MAINTENANCE_LIST_LABEL,
  line_status: LINE_STATUS_LABEL,
  form_kind: DOCUMENT_KIND_LABEL,
  language: { en: 'English', ar: 'Arabic' },
};

export function valueLabel(key: string, value: unknown): string {
  if (value === null || value === undefined || value === '') return t('empty');
  if (typeof value === 'boolean') return t(value ? 'Yes' : 'No');
  if (typeof value === 'object') return JSON.stringify(value);
  const text = String(value);
  const field = snake(key).replace(/_(in|out)$/, '');
  const known = VALUE_LABEL[field]?.[text];
  if (known) return t(known);
  if (field === 'rating' && (RATINGS as readonly string[]).includes(text)) return t(text);
  const coded = isArabic() ? ARABIC_VALUE_LABEL[field]?.[text] : undefined;
  if (coded) return t(coded);
  return /^\d{4}-\d{2}-\d{2}/.test(text) ? formatDate(text) : text;
}

const str = (v: unknown): string => (typeof v === 'string' ? v : v == null ? '' : String(v));
const condition = (v: unknown): string => (typeof v === 'string' && v in CONDITION_LABEL ? t(CONDITION_LABEL[v as Condition]).toLowerCase() : '');
const cost = (v: unknown): string => (v === null || v === undefined || !Number.isFinite(Number(v)) ? str(v) : formatCost(Number(v)));
const state = (v: unknown): string => (typeof v === 'string' && v in ITEM_STATUS_LABEL ? t(ITEM_STATUS_LABEL[v as ItemStatus]).toLowerCase() : str(v));
const companyName = (v: unknown): string => (str(v) === UNPAID_STOCK ? t(UNPAID_STOCK) : str(v));
const nounOf = (type: string): string => {
  const noun = ENTITY_NOUN[type];
  return noun ? t(noun) : type;
};
const separator = (): string => (isArabic() ? '، ' : ', ');

export function describeEntry(entry: ActivityEntry): string {
  const d = entry.details ?? {};
  const label = entry.entityLabel || nounOf(entry.entityType);
  const noun = nounOf(entry.entityType);
  const changed = entry.changes ? Object.keys(entry.changes).map(fieldLabel).map((s) => s.toLowerCase()) : [];

  switch (entry.action) {
    case 'created': return t('added {noun} {label}', { noun, label });
    case 'auto_created': return t('created {label} from an acknowledgement document', { label });
    case 'updated': return changed.length ? t('updated {label}: {fields}', { label, fields: changed.join(separator()) }) : t('updated {label}', { label });
    case 'deleted': return t('deleted {noun} {label}', { noun, label });
    case 'admin_delete': return t('deleted {label}; everything they held went back to stock', { label });
    case 'trashed': return t('deleted {noun} {label}: it is in Recovery for 30 days', { noun, label: recoveryLabel(entry, label) });
    case 'restored': return t('restored {noun} {label} from Recovery', { noun, label: recoveryLabel(entry, label) });
    case 'imported': return t('imported {summary}', { summary: importSummary(d) });
    case 'synced': return d.company
      ? t('synced {company} from Dynamics: {summary}', { company: str(d.company), summary: syncSummary(d) })
      : t('synced from Dynamics: {summary}', { summary: syncSummary(d) });
    case 'sync_failed': return t('tried to sync from Dynamics, but it failed: {reason} Nothing was changed.', { reason: str(d.reason) });
    case 'hr_marked_inactive': return d.ended_on
      ? t('marked {label} inactive from HR: the employment ended on {date}', { label, date: formatDate(str(d.ended_on)) })
      : t('marked {label} inactive from HR', { label });
    case 'hr_kept_active': return t('kept {label} active; the Inactive from HR mark was removed', { label });
    case 'hr_mark_cleared': return t('removed the Inactive from HR mark of {label}: Dynamics shows them employed again', { label });
    case 'transferred': return t('transferred {label} from {from} to {to}', { label, from: str(d.from_employee), to: str(d.employee) });
    case 'employee_left': return t('made {label} inactive', { label });
    case 'employee_reactivated': return t('made {label} active again', { label });
    case 'kind_changed': {
      const to = str(entry.changes?.kind?.to);
      return to === 'device' ? t('changed {label} into a device', { label }) : t('changed {label} into an accessory', { label });
    }
    case 'state_changed': {
      const from = state(entry.changes?.status?.from);
      const to = state(entry.changes?.status?.to);
      const who = str(d.employee);
      const doc = document(d.document);
      if (!doc && d.admin_delete !== true && entry.changes?.status?.to === 'in_stock' && who && ['assigned', 'on_hold'].includes(str(entry.changes?.status?.from))) {
        return t('took {label} back from {employee} to stock', { label, employee: who });
      }
      const holder = who ? ` (${who})` : '';
      if (d.admin_delete === true) return t('moved {label} from {from} to {to}{holder} when the employee was deleted', { label, from, to, holder });
      if (doc) return t('moved {label} from {from} to {to}{holder} through {document}', { label, from, to, holder, document: documentText(doc) });
      return t('moved {label} from {from} to {to}{holder}', { label, from, to, holder });
    }
    case 'company_moved': {
      const doc = document(d.document);
      const who = str(d.employee);
      const places = { label, from: companyName(d.from_company), to: companyName(d.to_company), employee: who, document: documentText(doc) };
      if (d.reason === 'acknowledgement') {
        return doc ? t('moved {label} from {from} to {to} for {employee} through {document}', places) : t('moved {label} from {from} to {to} for {employee}', places);
      }
      if (d.reason === 'back_to_unpaid_stock') {
        return who ? t('moved {label} from {from} back to {to}; it had been with {employee}', places) : t('moved {label} from {from} back to {to}', places);
      }
      return doc ? t('moved {label} with {employee} from {from} to {to} through {document}', places) : t('moved {label} with {employee} from {from} to {to}', places);
    }
    case 'maintenance': return describeMaintenance(label, d);
    case 'assigned': {
      const cond = condition(d.condition);
      const number = str(d.custody_number);
      return t('assigned {label} to {employee}{condition}{acknowledgement}', {
        label, employee: str(d.employee),
        condition: cond ? t(', condition {condition}', { condition: cond }) : '',
        acknowledgement: number ? t(', acknowledgement {number}', { number }) : '',
      });
    }
    case 'returned': {
      const reason = str(d.reason);
      const cond = condition(d.condition);
      const places = { label, employee: str(d.employee), condition: cond ? t(', condition {condition}', { condition: cond }) : '' };
      if (reason === 'employee_left') return t('returned {label} from {employee} because they left the company{condition}', places);
      if (reason === 'transfer') return t('returned {label} from {employee} for a transfer{condition}', places);
      return t('returned {label} from {employee}{condition}', places);
    }
    case 'custody_generated': return t('made the PDF of {document}', { document: named(entry) });
    case 'custody_signed': return t('uploaded the signed copy of {document}', { document: named(entry) });
    case 'custody_void': return t('cancelled {document}', { document: named(entry) });
    case 'signed_copy_removed': return t('removed the signed copy of {document}', { document: named(entry) });
    case 'signed_copy_replaced': return t('replaced the signed copy of {document}', { document: named(entry) });
    case 'returned_to_holder': return t('gave {label} back to {employee}: the transfer to {from} was cancelled', { label, employee: str(d.employee), from: str(d.from_employee) });
    case 'custody_draft': return t('moved {document} back to draft', { document: named(entry) });
    case 'auto_linked': {
      const places = { item: str(d.item), document: label };
      return str(d.link_source) === 'auto_created' ? t('linked {item} to {document} as a new device', places) : t('linked {item} to {document} by serial number', places);
    }
    case 'custody_item_linked': {
      const places = { item: str(d.item), document: label };
      return str(d.link_source) === 'possible_match' ? t('linked {item} to {document} as a confirmed possible match', places) : t('linked {item} to {document}', places);
    }
    default: return `${t(humanize(entry.action)).toLowerCase()} ${label}`;
  }
}

export const NAMELESS_DOCUMENT = 'a document dated before 2027';

const IMPORT_WITHOUT_DOCUMENT = 'the import, with no acknowledgement';
const IMPORT_DOCUMENT = 'the import';

const DOCUMENT_NUMBER = /^[A-Z0-9]+-(?:[A-Z]{2}-)?(\d{4})-\d+$/;

export function shownNumber(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const year = DOCUMENT_NUMBER.exec(value.trim())?.[1];
  return year && Number(year) < 2027 ? 'N/A' : value;
}

const NUMBER_FIELDS = new Set(['number', 'original_number', 'originalNumber']);

export function entryAsSeen(entry: ActivityEntry): ActivityEntry {
  const details = entry.details ? { ...entry.details } : null;
  if (details) {
    for (const key of ['document', 'custody_number']) if (key in details) details[key] = shownNumber(details[key]);
  }
  const changes = entry.changes ? Object.fromEntries(Object.entries(entry.changes).map(([key, change]) => (
    NUMBER_FIELDS.has(key) ? [key, { from: shownNumber(change.from), to: shownNumber(change.to) }] : [key, change]
  ))) : null;
  return {
    ...entry,
    entityLabel: entry.entityType === 'custody_form' ? String(shownNumber(entry.entityLabel) ?? '') : entry.entityLabel,
    details: details as ActivityEntry['details'],
    changes: changes as ActivityEntry['changes'],
  };
}

const document = (v: unknown): string => (str(v) === 'N/A' ? '' : str(v));
const documentText = (doc: string): string => (doc === IMPORT_DOCUMENT || doc === IMPORT_WITHOUT_DOCUMENT ? t(doc) : doc);
const named = (entry: ActivityEntry): string => (entry.entityLabel && entry.entityLabel !== 'N/A' ? entry.entityLabel : t(NAMELESS_DOCUMENT));

function recoveryLabel(entry: ActivityEntry, label: string): string {
  if (entry.entityType === 'custody_form') return named(entry);
  if (entry.entityType !== 'company_document') return label;
  const kind = COMPANY_DOCUMENT_LABEL[entry.entityLabel as keyof typeof COMPANY_DOCUMENT_LABEL];
  const file = str(entry.details?.file);
  return [kind ? t(kind) : entry.entityLabel, file ? `(${file})` : ''].filter(Boolean).join(' ');
}

const joined = (parts: string[]): string => (parts.length === 1 ? parts[0]! : t('{list} and {last}', { list: parts.slice(0, -1).join(separator()), last: parts[parts.length - 1]! }));

export function importSummary(d: Record<string, unknown>): string {
  const n = (key: string): number => Number(d[key] ?? 0) || 0;
  const parts = [
    n('employees') ? plural(n('employees'), 'employee') : '', n('items') ? plural(n('items'), 'item') : '', n('documents') ? plural(n('documents'), 'document') : '',
    n('employees_updated') ? t('updated {count}', { count: plural(n('employees_updated'), 'employee') }) : '',
  ].filter(Boolean);
  if (!parts.length) return t('data from Excel');
  return joined(parts);
}

export function syncSummary(d: Record<string, unknown>): string {
  const n = (key: string): number => Number(d[key] ?? 0) || 0;
  return [
    t('{n} added', { n: n('added') }), t('{n} updated', { n: n('updated') }), t('{n} marked inactive from HR', { n: n('marked') }),
    n('cleared') ? t('{n} no longer marked', { n: n('cleared') }) : '', n('in_trash') ? t('{count} left in Recovery', { count: plural(n('in_trash'), 'employee') }) : '',
  ].filter(Boolean).join(separator());
}

function describeMaintenance(label: string, d: Record<string, unknown>): string {
  const who = str(d.employee);
  const place = str(d.maintenance_company) || str(d.repair_place);
  switch (d.step) {
    case 'entered': return t('sent {label} to maintenance{at}{holder}: {problem}{temporary}', {
      label, problem: str(d.problem),
      at: str(d.maintenance_company) ? t(' at {place}', { place: str(d.maintenance_company) }) : '',
      holder: who ? t(', held by {employee}', { employee: who }) : '',
      temporary: d.temporary ? t(' (temporary device: {item})', { item: str(d.temporary) }) : '',
    });
    case 'temporary_given': return t('gave {label} to {employee} as a temporary device in place of {item}', { label, employee: who, item: str(d.instead_of) });
    case 'quotation': return place ? t('recorded a quotation for {label}: {place}, cost {cost}', { label, place, cost: cost(d.cost) }) : t('recorded a quotation for {label}: cost {cost}', { label, cost: cost(d.cost) });
    case 'repair_approved': return t('decided that {label} will be repaired at {place}', { label, place });
    case 'moved_to_damaged': return who ? t('moved {label} to the Damaged list; it left {employee}', { label, employee: who }) : t('moved {label} to the Damaged list', { label });
    case 'moved_to_repairable': return t('moved {label} back to the Repairable list', { label });
    case 'repaired': return who ? t('marked {label} as repaired; it went back to {employee}', { label, employee: who }) : t('marked {label} as repaired; it went back to stock', { label });
    case 'came_back': return t('marked {label} as came back from repair; it waits for its invoice', { label });
    case 'invoice': return (d.paid_by === 'employee'
      ? who ? t('uploaded the repair invoice of {label}, {cost}, paid by the employee; it went back to {employee}', { label, cost: cost(d.cost), employee: who }) : t('uploaded the repair invoice of {label}, {cost}, paid by the employee', { label, cost: cost(d.cost) })
      : who ? t('uploaded the repair invoice of {label}, {cost}, paid by the company; it went back to {employee}', { label, cost: cost(d.cost), employee: who }) : t('uploaded the repair invoice of {label}, {cost}, paid by the company; it went back to stock', { label, cost: cost(d.cost) }));
    case 'back_to_stock': return who ? t('put {label} back in stock; it left {employee}', { label, employee: who }) : t('put {label} back in stock', { label });
    case 'temporary_returned': return who ? t('returned the temporary device {label} from {employee} to stock', { label, employee: who }) : t('returned the temporary device {label} to stock', { label });
    default: return t('updated the maintenance of {label}', { label });
  }
}

export const ACTION_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '', label: 'Any action' },
  { value: 'created', label: 'Added' },
  { value: 'updated', label: 'Updated' },
  { value: 'imported', label: 'Imported from Excel' },
  { value: 'synced', label: 'Synced from Dynamics' },
  { value: 'sync_failed', label: 'Sync from Dynamics failed' },
  { value: 'hr_marked_inactive', label: 'Marked inactive from HR' },
  { value: 'hr_kept_active', label: 'Kept active (HR mark removed)' },
  { value: 'trashed', label: 'Deleted (moved to Recovery)' },
  { value: 'restored', label: 'Restored from Recovery' },
  { value: 'transferred', label: 'Transferred to another employee' },
  { value: 'state_changed', label: 'Item state changed' },
  { value: 'company_moved', label: 'Item moved to another company or stock' },
  { value: 'maintenance', label: 'Maintenance' },
  { value: 'employee_left', label: 'Employee made inactive' },
  { value: 'employee_reactivated', label: 'Employee made active again' },
  { value: 'kind_changed', label: 'Device / accessory changed' },
  { value: 'auto_created', label: 'Auto-created item' },
  { value: 'auto_linked', label: 'Auto-linked to acknowledgement' },
  { value: 'custody_item_linked', label: 'Linked to acknowledgement' },
  { value: 'custody_generated', label: 'Document PDF made' },
  { value: 'custody_signed', label: 'Signed copy uploaded' },
  { value: 'custody_void', label: 'Document cancelled' },
  { value: 'signed_copy_replaced', label: 'Signed copy replaced' },
  { value: 'signed_copy_removed', label: 'Signed copy removed' },
  { value: 'returned_to_holder', label: 'Given back to the previous holder' },
];

export const ENTITY_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '', label: 'Any record' },
  { value: 'employee', label: 'Employees' },
  { value: 'item', label: 'Items' },
  { value: 'custody_form', label: 'Documents' },
  { value: 'company', label: 'Companies' },
  { value: 'company_document', label: 'Company documents' },
  { value: 'profile', label: 'Users' },
  { value: 'supplier', label: 'Suppliers' },
];
