import type { Company, CompanyDocument, CompanyDocumentKind } from '@/data/types';
import { t } from '@/i18n/translate';
import { documentFileProblem } from '@/lib/document-files';

export const DOCUMENT_KINDS: ReadonlyArray<{ kind: CompanyDocumentKind; label: string }> = [
  { kind: 'commercial_registration', label: 'Commercial Registration' },
  { kind: 'vat_certificate', label: 'VAT Certificate' },
  { kind: 'national_address', label: 'National Address' },
];
export const KIND_LABEL = Object.fromEntries(DOCUMENT_KINDS.map((k) => [k.kind, k.label])) as Record<CompanyDocumentKind, string>;

const compact = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]/g, '');
const words = (text: string): string[] => text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

export function kindOfName(name: string): CompanyDocumentKind | null {
  const c = compact(name);
  const w = words(name);
  const found = new Set<CompanyDocumentKind>();
  if (c.includes('commercialregistration') || w.includes('commercial') || w.includes('cr')) found.add('commercial_registration');
  if (c.includes('vatcertificate') || w.includes('vat') || w.includes('tax')) found.add('vat_certificate');
  if (c.includes('nationaladdress') || w.includes('national') || w.includes('address')) found.add('national_address');
  return found.size === 1 ? [...found][0]! : null;
}

export function companyOfName<C extends Pick<Company, 'id' | 'name'>>(fileName: string, companies: readonly C[]): C | null {
  const base = compact(fileName.replace(/\.[^.]*$/, ''));
  if (!base) return null;
  const exact = companies.filter((c) => compact(c.name) === base);
  if (exact.length === 1) return exact[0]!;
  const within = companies.filter((c) => compact(c.name) && base.includes(compact(c.name)));
  return within.length === 1 ? within[0]! : null;
}

const SYSTEM_FILE = /^(\.|thumbs\.db$|desktop\.ini$)/i;

export interface PickedFile<F> { path: string; file: F }
export interface Placement<F> { companyId: string; kind: CompanyDocumentKind; path: string; file: F; replaces: boolean }
export interface NotPlaced { path: string; reason: string }
export interface DocumentPlan<F> { placed: Array<Placement<F>>; notPlaced: NotPlaced[] }

export function planDocuments<F extends { name: string; size: number }, C extends Pick<Company, 'id' | 'name'>>(
  files: ReadonlyArray<PickedFile<F>>, companies: readonly C[], existing: ReadonlyArray<Pick<CompanyDocument, 'companyId' | 'kind'>>,
): DocumentPlan<F> {
  const notPlaced: NotPlaced[] = [];
  const candidates: Array<Placement<F>> = [];
  for (const { path, file } of files) {
    if (SYSTEM_FILE.test(file.name)) continue;
    const problem = documentFileProblem(file);
    if (problem) { notPlaced.push({ path, reason: t(problem) }); continue; }
    const folders = path.split('/').slice(0, -1).reverse();
    const kind = folders.map(kindOfName).find(Boolean) ?? kindOfName(file.name.replace(/\.[^.]*$/, ''));
    if (!kind) { notPlaced.push({ path, reason: t('No Commercial Registration, VAT Certificate or National Address folder above it') }); continue; }
    const company = companyOfName(file.name, companies);
    if (!company) { notPlaced.push({ path, reason: t('The file name is not the name of one of the companies') }); continue; }
    candidates.push({ companyId: company.id, kind, path, file, replaces: existing.some((d) => d.companyId === company.id && d.kind === kind) });
  }
  const placeOf = (p: Placement<F>) => `${p.companyId}:${p.kind}`;
  const count = new Map<string, number>();
  for (const p of candidates) count.set(placeOf(p), (count.get(placeOf(p)) ?? 0) + 1);
  const placed = candidates.filter((p) => count.get(placeOf(p)) === 1);
  for (const p of candidates.filter((c) => count.get(placeOf(c))! > 1)) {
    const name = companies.find((c) => c.id === p.companyId)?.name ?? '';
    notPlaced.push({ path: p.path, reason: t('More than one file for the {document} of {company}', { document: t(KIND_LABEL[p.kind]), company: name }) });
  }
  return { placed, notPlaced };
}
