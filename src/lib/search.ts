import type { CustodyForm, Employee, Item } from '@/data/types';
import { isArabic } from '@/i18n/language';
import { t } from '@/i18n/translate';
import { colour, itemType } from '@/i18n/values';
import { formatDate } from './dates';
import { CONDITION_LABEL, DOCUMENT_KIND_LABEL, ITEM_STATUS_LABEL, KIND_LABEL, originLabel } from './format';
import { searchText } from './list-filters';

const inArabic = (...values: string[]): string[] => (isArabic() ? values : []);

export function itemSearchText(item: Item, holderName = ''): string {
  return searchText(
    item.name, item.category, item.brand, item.model, item.serial, item.specs, item.color, item.notes, holderName,
    KIND_LABEL[item.kind], CONDITION_LABEL[item.condition], item.rating, ITEM_STATUS_LABEL[item.status],
    ...inArabic(itemType(item.category), colour(item.color), t(KIND_LABEL[item.kind]), t(CONDITION_LABEL[item.condition]), t(item.rating), t(ITEM_STATUS_LABEL[item.status])),
  );
}

export function employeeSearchText(employee: Employee): string {
  return searchText(
    employee.name, employee.employeeNumber, employee.email, employee.phone, employee.nationalId, employee.department, employee.departmentNumber,
    employee.position, employee.positionAr, employee.job, employee.managerName,
    employee.joinedOn, employee.leftOn,
  );
}

export function documentSearchText(form: CustodyForm): string {
  return searchText(
    form.number, DOCUMENT_KIND_LABEL[form.kind], form.employeeName, form.issuedOn, formatDate(form.issuedOn, 'en'), form.signedOn, form.notes, form.sourceFile,
    originLabel(form),
    ...inArabic(t(DOCUMENT_KIND_LABEL[form.kind]), formatDate(form.issuedOn), t(originLabel(form))),
  );
}
