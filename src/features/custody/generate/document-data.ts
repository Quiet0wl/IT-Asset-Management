import type { AckCondition, Company, CustodyForm, Employee, Item } from '@/data/types';
import { dateParts } from '@/lib/dates';
import { AppError } from '@/lib/errors';
import type { StandardDocumentKind } from './content';
import { ACK_CONDITION_LABEL } from '@/lib/format';
import { itemType } from '@/lib/derive';

export interface DocumentLineInput {
  item: Item;
  condition: AckCondition;
}

export interface DocumentItem {
  index: number;
  type: string;
  brand: string;
  spec: string;
  serial: string;
  condition: string;
  qty: number;
}

export interface DocumentData {
  kind: StandardDocumentKind;
  FormNumber: string;
  Company: string;
  Date: string;
  Name: string;
  EmployeeNumber: string;
  ID: string;
  Department: string;
  Designation: string;
  ContactNumber: string;
  items: DocumentItem[];
  CompanyLegalName: string;
}

function specOf(item: Item): string {
  const name = item.name.trim();
  const model = item.model.trim();
  const named = name && name !== itemType(item) && !model.toLowerCase().includes(name.toLowerCase()) ? name : '';
  return [named, model, item.specs.trim()].filter(Boolean).join(', ');
}

export function documentData(form: CustodyForm, employee: Employee, company: Company, items: DocumentLineInput[]): DocumentData {
  if (form.kind === 'legacy') throw new AppError('An acknowledgement on the old form is built from its company template.');
  return {
    kind: form.kind,
    FormNumber: form.number,
    Company: company.name,
    Date: dateParts(form.issuedOn).dmy,
    Name: employee.name,
    EmployeeNumber: employee.employeeNumber,
    ID: employee.nationalId,
    Department: employee.department,
    Designation: employee.position,
    ContactNumber: employee.phone,
    items: items.map(({ item, condition }, i) => ({
      index: i + 1,
      type: itemType(item),
      brand: item.brand,
      spec: specOf(item),
      serial: item.serial ?? '',
      condition: ACK_CONDITION_LABEL[condition],
      qty: 1,
    })),
    CompanyLegalName: company.legalName,
  };
}
