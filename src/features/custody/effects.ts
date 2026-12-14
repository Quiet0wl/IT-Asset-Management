import type { CustodyForm } from '@/data/types';
import { isAcknowledgementKind, isCompanyTransfer } from '@/lib/derive';
import { t } from '@/i18n/translate';

export function signEffect(form: CustodyForm): string {
  if (form.fromImport) return t('The acknowledgement becomes signed. Its items are already with the employee.');
  if (isCompanyTransfer(form)) return t('The employee and every item on it move to the new company.');
  if (isAcknowledgementKind(form.kind)) return t('Its items become assigned and locked to the employee. An item taken from another company or from Unpaid stock joins the company of the employee.');
  if (form.kind === 'clearance') return t('Every item returns to stock and the employee is marked as left on the signature date.');
  return form.linkedFormId ? t('The items go on hold under the new employee.') : t('The items return to stock.');
}

export function signedLock(form: CustodyForm): string | null {
  if (form.status !== 'signed') return null;
  if (isCompanyTransfer(form)) return t('The employee and the items have already moved to the new company, so this document stays as it is.');
  if (form.linkedFormId) return t('It is one half of a transfer made with a return form, so it stays as it is.');
  if (form.supersededByFormId) return t('A company transfer replaced this acknowledgement, so it stays as it is.');
  return null;
}

export function cancelEffect(form: CustodyForm): string {
  if (form.fromImport) return t('The document is dropped. Its items stay with the employee, with no acknowledgement.');
  if (form.status === 'signed') return `${t('What its signed copy did is undone first. The document keeps its number and its signed copy.')} ${signedCancelEffect(form)}`;
  if (isCompanyTransfer(form)) return t('The company transfer is dropped. The employee and the items stay where they are.');
  if (isAcknowledgementKind(form.kind)) return form.linkedFormId ? t('Both halves of the transfer are cancelled; the items stay with their current holder.') : t('Its items go back to stock, each where it was taken from.');
  return form.linkedFormId ? t('Both halves of the transfer are cancelled; the items stay assigned to their current holder.') : t('The items stay assigned to the employee.');
}

function signedCancelEffect(form: CustodyForm): string {
  if (isAcknowledgementKind(form.kind)) return t('Its items leave the employee and go back to the stock of the company.');
  if (form.kind === 'clearance') return t('Its items go back to the employee, who is active again.');
  return t('Its items go back to the employee.');
}
