import type { DataSource } from '@/data/source';
import type { CustodyForm, Employee } from '@/data/types';
import { errorMessage } from '@/lib/errors';
import { t } from '@/i18n/translate';
import type { DocumentLineInput } from './generate/document-data';

export interface BulkProgress { done: number; total: number; label: string }
export interface BulkFile { name: string; blob: Blob }
export interface BulkFailure { document: string; reason: string }
export interface BulkResult { files: BulkFile[]; failures: BulkFailure[] }

export type GenerateOne = (form: CustodyForm, employee: Employee, lines: DocumentLineInput[]) => Promise<BulkFile>;

const nameOf = (form: CustodyForm): string => (form.number === 'N/A' ? `${form.employeeName}, ${form.issuedOn}` : form.number);

export const awaitsSignature = (form: CustodyForm): boolean => form.kind === 'legacy' && (form.status === 'draft' || form.status === 'generated');

interface Job { form: CustodyForm; employee: Employee | undefined; lines: DocumentLineInput[]; missingItems: number }

async function jobsOf(companyId: string, source: Pick<DataSource, 'custody' | 'employees' | 'items'>): Promise<Job[]> {
  const forms = (await source.custody.list(companyId)).filter(awaitsSignature);
  if (!forms.length) return [];
  const [links, employees, items] = await Promise.all([source.custody.listItems(companyId), source.employees.list(companyId), source.items.list(companyId)]);
  const itemById = new Map(items.map((it) => [it.id, it]));
  return forms.map((form) => {
    const own = links.filter((l) => l.custodyFormId === form.id);
    const lines = own.flatMap((l) => { const item = itemById.get(l.itemId); return item ? [{ item, condition: l.condition }] : []; });
    return { form, employee: employees.find((e) => e.id === form.employeeId), lines, missingItems: own.length - lines.length };
  });
}

export async function generatePendingLegacy(
  companyIds: string[],
  source: Pick<DataSource, 'custody' | 'employees' | 'items'>,
  generate: GenerateOne,
  onProgress: (progress: BulkProgress) => void,
): Promise<BulkResult> {
  const jobs = (await Promise.all(companyIds.map((id) => jobsOf(id, source)))).flat().sort((a, b) => nameOf(a.form).localeCompare(nameOf(b.form)));
  const result: BulkResult = { files: [], failures: [] };
  for (const [index, job] of jobs.entries()) {
    onProgress({ done: index, total: jobs.length, label: nameOf(job.form) });
    try {
      if (!job.employee) throw new Error(t('The employee of this document was not found.'));
      if (job.missingItems) throw new Error(t('An item of this document was not found.'));
      if (!job.lines.length) throw new Error(t('The document has no items.'));
      result.files.push(await generate(job.form, job.employee, job.lines));
    } catch (err) {
      result.failures.push({ document: nameOf(job.form), reason: errorMessage(err) });
    }
  }
  onProgress({ done: jobs.length, total: jobs.length, label: t('Done') });
  return result;
}

export async function zipFiles(files: BulkFile[]): Promise<Blob> {
  const { default: PizZip } = await import('pizzip');
  const zip = new PizZip();
  for (const file of files) zip.file(file.name, await file.blob.arrayBuffer());
  return zip.generate({ type: 'blob', mimeType: 'application/zip' });
}
