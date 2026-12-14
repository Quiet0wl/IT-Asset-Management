import type { AckCondition, CustodyForm, Employee } from '@/data/types';
import { dateParts } from '@/lib/dates';
import { ACK_CONDITION_LABEL } from '@/lib/format';
import { itemType } from '@/lib/derive';
import type { DocumentLineInput } from '../document-data';

const EMPTY = 'N/A';

export type LegacyValues = Record<'Date' | 'Name' | 'Designation' | 'ContactNumber' | 'Department' | 'ID' | 'Item Type' | 'SerialNumber' | 'Brands' | 'ModelNumber' | 'Specification', string[]>;

const orEmpty = (value: string): string[] => [value.trim() || EMPTY];
const distinct = (values: string[]): string[] => [...new Set(values.map((v) => v.trim()).filter(Boolean))];

function typeLine(lines: DocumentLineInput[]): string {
  const groups = new Map<AckCondition, string[]>();
  for (const { item, condition } of lines) groups.set(condition, [...(groups.get(condition) ?? []), itemType(item)]);
  return [...groups].map(([condition, names]) => `${ACK_CONDITION_LABEL[condition]} (${names.join(' + ')})`).join(' + ');
}

const fullModel = (line: DocumentLineInput): string => [line.item.model, line.item.specs].map((v) => v.trim()).filter(Boolean).join(', ') || line.item.name.trim();

export function legacyValues(form: CustodyForm, employee: Employee, lines: DocumentLineInput[]): LegacyValues {
  return {
    Date: [dateParts(form.issuedOn).dmy],
    Name: orEmpty(employee.name),
    Designation: orEmpty(employee.position),
    ContactNumber: orEmpty(employee.phone),
    Department: orEmpty(employee.department),
    ID: orEmpty(employee.nationalId),
    'Item Type': orEmpty(typeLine(lines)),
    SerialNumber: lines.length ? lines.map(({ item }) => item.serial?.trim() || EMPTY) : [EMPTY],
    Brands: orEmpty(distinct(lines.map(({ item }) => item.brand)).join(' / ')),
    ModelNumber: orEmpty(lines.map(({ item }) => item.model.trim()).filter(Boolean).join(' / ')),
    Specification: lines.length ? lines.map(fullModel) : [EMPTY],
  };
}

const TOKEN = /\{\{([^}]+)\}\}/g;
const CONTACT_WITH_PLUS = /\+\s*(\{\{\s*ContactNumber\s*\}\})|(\{\{\s*ContactNumber\s*\}\})\s*\+/g;

export function fillLine(template: string, values: LegacyValues): string[] {
  const contact = values.ContactNumber[0] ?? '';
  const text = contact.startsWith('+') || contact === EMPTY ? template.replace(CONTACT_WITH_PLUS, '$1$2') : template;
  const out = [''];
  let last = 0;
  for (const match of text.matchAll(TOKEN)) {
    const lines = values[match[1]?.trim() as keyof LegacyValues] ?? [match[0]];
    out[out.length - 1] += text.slice(last, match.index) + (lines[0] ?? '');
    out.push(...lines.slice(1));
    last = (match.index ?? 0) + match[0].length;
  }
  out[out.length - 1] += text.slice(last);
  return out;
}
