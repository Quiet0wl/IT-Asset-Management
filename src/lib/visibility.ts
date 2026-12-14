import type { CustodyForm } from '@/data/types';
import { CURRENT_FORM_FROM, isPendingDocument } from './derive';

export const NO_SIGNED_COPY = 'No signed copy';

export const isImportedUnsigned = (form: CustodyForm): boolean => form.fromImport && isPendingDocument(form) && form.issuedOn < CURRENT_FORM_FROM;
