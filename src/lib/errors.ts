import { SERVER_MESSAGES } from '@/i18n/ar/server';
import { isArabic } from '@/i18n/language';
import { t } from '@/i18n/translate';

export class AppError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'AppError';
  }
}

const FRIENDLY: Array<[RegExp, string]> = [
  [/Failed to fetch|NetworkError|Load failed/i, 'Could not reach the server. Check your connection and try again.'],
  [/JWT expired|invalid claim|refresh_token_not_found/i, 'Your session has expired. Sign in again.'],
  [/row-level security|permission denied|violates row-level/i, 'You do not have permission to do that.'],
  [/duplicate key.*items_serial_key_unique/i, 'Another item already has this serial number. If it is not in the list, it is in Settings, Recovery.'],
  [/duplicate key.*employees_number_unique/i, 'An employee with this personnel number already exists in this company. If they are not in the list, they are in Settings, Recovery.'],
  [/duplicate key.*companies_name_key/i, 'A company with this name already exists.'],
  [/Invalid login credentials/i, 'Wrong email or password.'],
  [/assignments_open_item_unique/i, 'One of the items is already assigned to someone.'],
  [/duplicate key.*suppliers_name_unique/i, 'A supplier with this name already exists.'],
  [/violates foreign key constraint.*items_supplier_id_fkey/i, 'This supplier still has items. Change their supplier or delete them first.'],
  [/violates foreign key constraint.*employees/i, 'This record is still referenced by other records and cannot be deleted.'],
  [/Payload too large|exceeded the maximum allowed size/i, 'The file is too large.'],
  [/mime type .* is not supported/i, 'This file type is not allowed.'],
];

const REWORDED: Array<[RegExp, string]> = [
  [/^A legacy acknowledgement holds at most five items, and an acknowledgement dated before 1 January 2027 is on the old form: this one would hold (\d+)\./,
    'An acknowledgement dated before 1 January 2027 is on the old form, which holds at most five items: this one would hold $1.'],
  [/^A legacy acknowledgement holds/, 'The old form holds'],
];
const reword = (raw: string): string => REWORDED.reduce((text, [pattern, wording]) => text.replace(pattern, wording), raw);

function fromServer(raw: string): string {
  if (!isArabic()) return raw;
  for (const [pattern, arabic] of SERVER_MESSAGES) if (pattern.test(raw)) return raw.replace(pattern, arabic);
  return t(raw);
}

export function errorMessage(err: unknown, fallback = 'Something went wrong. Try again.'): string {
  if (err instanceof AppError) return t(err.message);
  const raw = reword(err instanceof Error ? err.message : typeof err === 'string' ? err : '');
  if (!raw) return t(fallback);
  for (const [pattern, message] of FRIENDLY) if (pattern.test(raw)) return t(message);
  return raw.length > 200 ? t(fallback) : fromServer(raw);
}
