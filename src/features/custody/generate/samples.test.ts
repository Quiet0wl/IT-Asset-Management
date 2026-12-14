import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import type { Company, CustodyForm, DocumentKind, Employee, Item } from '@/data/types';
import { documentData, type DocumentLineInput } from './document-data';
import type { Branding } from './branding';
import { FONT_FILES, type FontFiles } from './fonts';
import { buildDocumentPdf } from './pdf/build-pdf';
import { buildDocumentDocx } from './word/build-docx';

const publicDir = fileURLToPath(new URL('../../../../public/', import.meta.url));
const outDir = process.env.ACK_SAMPLES_DIR;

const company = (id: string, name: string, color: string, legalName: string): Company => ({ id, name, code: name.toUpperCase(), color, sortOrder: 1, logoPath: `builtin/${name.toLowerCase()}.png`, legalName });
const nukhbawi = company('co-nukhbawi', 'Nukhbawi', '#525252', 'شركة النخبوي القابضة');
const lamsa = company('co-lamsa', 'Lamsa', '#666666', 'شركة لمسة للتصميم');
const wahj = company('co-wahj', 'Wahj', '#404040', 'شركة وهج للنقل');

const employee = (companyId: string): Employee => ({
  id: 'e', companyId, name: 'Bader Al-Hamdan', employeeNumber: 'F1001', email: 'a@nukhbawi.example', phone: '0501234567', nationalId: '1012345678',
  department: 'Information Technology', position: 'IT Lead', managerName: 'Ruba Al-Ajmi', managerNumber: '', positionAr: '', departmentNumber: '', job: '', status: 'active', joinedOn: '2024-02-01', leftOn: null, hrInactive: false, hrInactiveOn: null, createdAt: '', updatedAt: '',
});
const SERIES: Record<DocumentKind, string> = { acknowledgement: '', legacy: 'LG-', return: 'RT-', clearance: 'CL-' };
const form = (c: Company, kind: DocumentKind = 'acknowledgement'): CustodyForm => ({
  id: 'f', companyId: c.id, employeeId: 'e', employeeName: 'Bader Al-Hamdan', number: `${c.code}-${SERIES[kind]}2026-0007`, kind, status: 'draft', origin: 'generated',
  issuedOn: '2026-11-04', generatedPath: null, signedPath: null, signedOn: null, needsReview: false, intake: null, notes: '', linkedFormId: null,
  cancelledNumber: null, supersededByFormId: null, fromCompanyId: null, sourceFile: null, fromImport: false, imported: false, createdAt: '', updatedAt: '',
});
const item = (id: string, name: string, brand: string, model: string, specs: string, serial: string | null, condition: Item['condition'] = 'used'): Item => ({
  id, companyId: 'co', supplierId: null, kind: 'device', category: '', name, brand, model, serial, specs, condition, rating: '', color: '', status: 'in_stock', source: 'manual', notes: '', createdAt: '', updatedAt: '',
});
const FIVE: DocumentLineInput[] = [
  { item: item('1', 'MacBook Pro 16', 'Apple', 'A2991', 'M3 Max, 36 GB, 1 TB', 'NUKHBAWI1X9K2L3M', 'new'), condition: 'new' },
  { item: item('2', 'Dell XPS 13', 'Dell', '9340', 'Core Ultra 7, 16 GB, 512 GB', 'DX13ABC'), condition: 'used' },
  { item: item('3', 'LG UltraFine 27', 'LG', '27UQ850', '27 inch, 4K', 'LG27X0012'), condition: 'used' },
  { item: item('4', 'Logitech MX Master 3S', 'Logitech', '910-006559', 'Graphite', '2311LZ0K8W', 'new'), condition: 'new' },
  { item: item('5', 'USB-C 96W power adapter', 'Apple', 'A2166', '', null, 'new'), condition: 'new' },
];
const many = (count: number): DocumentLineInput[] => Array.from({ length: count }, (_, i) => {
  const base = FIVE[i % FIVE.length]!;
  return { item: { ...base.item, id: String(i + 1), serial: base.item.serial ? `${base.item.serial.slice(0, -2)}${String(i + 10).padStart(2, '0')}` : null }, condition: base.condition };
});

async function fonts(): Promise<FontFiles> {
  const entries = await Promise.all(Object.entries(FONT_FILES).map(async ([key, file]) => [key, new Uint8Array(await readFile(join(publicDir, 'fonts', file)))]));
  return Object.fromEntries(entries) as FontFiles;
}

async function branding(c: Company): Promise<Branding> {
  const bytes = new Uint8Array(await readFile(join(publicDir, 'branding', 'nukhbawi.png')));
  return { accent: c.color, companyName: c.name, logo: { bytes, type: 'png' } };
}

async function save(name: string, bytes: Uint8Array | Blob): Promise<void> {
  if (!outDir) return;
  await mkdir(outDir, { recursive: true });
  await writeFile(join(outDir, name), bytes instanceof Blob ? new Uint8Array(await bytes.arrayBuffer()) : bytes);
}

describe('sample acknowledgements', () => {
  it('produces one-page and multi-page samples in PDF and Word', async () => {
    const files = await fonts();
    const cases: Array<[string, Company, DocumentLineInput[], number, DocumentKind]> = [
      ['nukhbawi-5-items', nukhbawi, FIVE, 1, 'acknowledgement'], ['lamsa-1-item', lamsa, FIVE.slice(0, 1), 1, 'acknowledgement'], ['lamsa-25-items', lamsa, many(25), 2, 'acknowledgement'],
      ['wahj-1-item', wahj, FIVE.slice(0, 1), 1, 'acknowledgement'], ['wahj-25-items', wahj, many(25), 2, 'acknowledgement'],
      ['lamsa-return-2-items', lamsa, FIVE.slice(0, 2), 1, 'return'], ['lamsa-clearance-5-items', lamsa, FIVE, 1, 'clearance'],
    ];
    for (const [name, c, items, pages, kind] of cases) {
      const data = documentData(form(c, kind), employee(c.id), c, items);
      const b = await branding(c);
      const pdf = await buildDocumentPdf(data, b, files);
      const word = await buildDocumentDocx(data, b, files);
      expect((await PDFDocument.load(pdf)).getPageCount()).toBe(pages);
      expect(word.size).toBeGreaterThan(300_000);
      await save(`${name}.pdf`, pdf);
      await save(`${name}.docx`, word);
    }
  });
});
