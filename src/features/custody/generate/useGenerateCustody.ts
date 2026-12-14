import { useCallback, useMemo } from 'react';
import { useCompany } from '@/app/providers/CompanyProvider';
import { useDataSource } from '@/data/DataSourceContext';
import type { Company, CustodyForm, Employee } from '@/data/types';
import { LEGACY_MAX_ITEMS } from '@/lib/derive';
import { AppError } from '@/lib/errors';
import { downloadBlob, safeFilename } from '@/lib/download';
import { documentData, type DocumentLineInput } from './document-data';
import { DOCUMENT_CONTENT } from './content';
import { loadFontFiles } from './fonts';
import { buildDocumentPdf } from './pdf/build-pdf';
import { logoBitmap } from './pdf/logo';
import { buildDocumentDocx } from './word/build-docx';
import { buildLegacyPdf } from './legacy/build-legacy-pdf';
import { fillLegacyDocx } from './legacy/fill-docx';
import { legacyValues } from './legacy/legacy-values';
import { loadLegacyTemplate } from './legacy/templates';

const documentName = (form: CustodyForm): string => DOCUMENT_CONTENT[form.kind === 'legacy' ? 'acknowledgement' : form.kind].name;

export function useGenerateDocument() {
  const source = useDataSource();
  const { companies } = useCompany();

  const companyOf = useCallback((form: CustodyForm): Company => {
    const company = companies.find((c) => c.id === form.companyId);
    if (!company) throw new AppError('Company not found');
    return company;
  }, [companies]);

  const branding = useCallback(async (company: Company) => {
    const logo = await source.companies.logoFile(company).then(logoBitmap);
    return { accent: company.color, companyName: company.name, logo };
  }, [source]);

  const legacy = useCallback(async (form: CustodyForm, employee: Employee, items: DocumentLineInput[]) => {
    if (items.length > LEGACY_MAX_ITEMS) throw new AppError(`An acknowledgement on the old form holds at most ${LEGACY_MAX_ITEMS} items; this one has ${items.length}.`);
    return { template: await loadLegacyTemplate(), values: legacyValues(form, employee, items) };
  }, []);

  const fileName = (form: CustodyForm, employee: Employee, ext: string) => safeFilename(`${form.number === 'N/A' ? form.issuedOn : form.number} ${documentName(form)} ${employee.name}.${ext}`);

  const pdfBytes = useCallback(async (form: CustodyForm, employee: Employee, items: DocumentLineInput[]): Promise<Uint8Array> => {
    const fonts = await loadFontFiles();
    if (form.kind === 'legacy') {
      const { template, values } = await legacy(form, employee, items);
      return buildLegacyPdf(values, template.layout, template.background, fonts, `${form.number} ${documentName(form)}`);
    }
    const company = companyOf(form);
    return buildDocumentPdf(documentData(form, employee, company, items), await branding(company), fonts);
  }, [legacy, companyOf, branding]);

  const file = useCallback(async (form: CustodyForm, employee: Employee, items: DocumentLineInput[]): Promise<{ form: CustodyForm; blob: Blob; name: string }> => {
    const blob = new Blob([new Uint8Array(await pdfBytes(form, employee, items))], { type: 'application/pdf' });
    return { form: await source.custody.saveGenerated(form.id, blob), blob, name: fileName(form, employee, 'pdf') };
  }, [source, pdfBytes]);

  const pdf = useCallback(async (form: CustodyForm, employee: Employee, items: DocumentLineInput[]): Promise<CustodyForm> => {
    const made = await file(form, employee, items);
    downloadBlob(made.blob, made.name);
    return made.form;
  }, [file]);

  const save = useCallback(async (form: CustodyForm, employee: Employee, items: DocumentLineInput[]): Promise<CustodyForm> => (await file(form, employee, items)).form, [file]);

  const word = useCallback(async (form: CustodyForm, employee: Employee, items: DocumentLineInput[]): Promise<void> => {
    let blob: Blob;
    if (form.kind === 'legacy') {
      const { template, values } = await legacy(form, employee, items);
      blob = await fillLegacyDocx(template.docx, values, template.layout);
    } else {
      const company = companyOf(form);
      blob = await buildDocumentDocx(documentData(form, employee, company, items), await branding(company), await loadFontFiles());
    }
    downloadBlob(blob, fileName(form, employee, 'docx'));
  }, [legacy, companyOf, branding]);

  return useMemo(() => ({ pdf, save, word, file }), [pdf, save, word, file]);
}
