import { useCallback } from 'react';
import { useNavigate } from 'react-router';
import type { CustodyForm, Employee } from '@/data/types';
import { useAction } from '@/data/useAction';
import { errorMessage } from '@/lib/errors';
import { t } from '@/i18n/translate';
import { documentLabel } from '@/lib/format';
import type { DocumentLineInput } from './generate/document-data';
import { useGenerateDocument } from './generate/useGenerateCustody';

export interface CreateDocumentStep {
  make: () => Promise<CustodyForm>;
  employee: Employee;
  lines: DocumentLineInput[];
}

export interface CreatedDocument {
  form: CustodyForm;
  pdfError: string | null;
}

export function useCreateDocument() {
  const generate = useGenerateDocument();
  const navigate = useNavigate();
  const { run, busy } = useAction();

  const create = useCallback(async (step: CreateDocumentStep, success: (form: CustodyForm) => string): Promise<CreatedDocument> => {
    const form = await run(step.make, { rethrow: true });
    if (!form) throw new Error(t('The document was not created'));
    try {
      await run(() => generate.save(form, step.employee, step.lines), { success: success(form), rethrow: true });
      navigate(`/acknowledgements/${form.id}`);
      return { form, pdfError: null };
    } catch (err) {
      return { form, pdfError: t('{document} was saved, but the PDF could not be generated: {error}', { document: documentLabel(form), error: errorMessage(err) }) };
    }
  }, [run, generate, navigate]);

  return { create, busy };
}
