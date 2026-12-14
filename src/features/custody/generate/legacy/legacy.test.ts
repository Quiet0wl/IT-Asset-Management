import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import PizZip from 'pizzip';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import type { CustodyForm, Employee, Item } from '@/data/types';
import type { DocumentLineInput } from '../document-data';
import { FONT_FILES, type FontFiles } from '../fonts';
import { buildLegacyPdf } from './build-legacy-pdf';
import { fillLegacyDocx } from './fill-docx';
import { LEGACY_LAYOUT } from './layouts';
import { fillLine, legacyValues } from './legacy-values';

const publicDir = fileURLToPath(new URL('../../../../../public/', import.meta.url));
const outDir = process.env.ACK_SAMPLES_DIR;

const employee: Employee = {
  id: 'e', companyId: 'co', name: 'Bader Al-Hamdan', employeeNumber: 'F1001', email: '', phone: '+966501234567', nationalId: '1012345678',
  department: 'Information Technology', position: 'IT Lead', positionAr: '', departmentNumber: '', job: '', managerName: '', managerNumber: '', status: 'active',
  joinedOn: null, leftOn: null, hrInactive: false, hrInactiveOn: null, createdAt: '', updatedAt: '',
};
const form: CustodyForm = {
  id: 'f', companyId: 'co', employeeId: 'e', employeeName: employee.name, number: 'LAMSA-LG-2024-0001', kind: 'legacy', status: 'draft', origin: 'generated',
  issuedOn: '2024-05-12', generatedPath: null, signedPath: null, signedOn: null, needsReview: false, intake: null, notes: '', linkedFormId: null,
  cancelledNumber: null, supersededByFormId: null, fromCompanyId: null, sourceFile: null, fromImport: false, imported: false, createdAt: '', updatedAt: '',
};
const item = (name: string, brand: string, model: string, serial: string | null): Item => ({
  id: name, companyId: 'co', supplierId: null, kind: 'device', category: '', name, brand, model, serial, specs: '', condition: 'used', rating: '', color: '',
  status: 'in_stock', source: 'manual', notes: '', createdAt: '', updatedAt: '',
});
const used = (it: Item): DocumentLineInput => ({ item: it, condition: 'used' });
const FIVE = [
  used(item('Laptop', 'Apple', 'MacBook Pro 14" M3', 'C02XK1R2JGH5')), used(item('Mouse', 'Apple', 'Magic Mouse', null)),
  used(item('Keyboard', 'Apple', 'Magic Keyboard with Numeric Keypad', 'MK9PL3T6V')), used(item('Monitor', 'LG', 'LG 27MR400-B 27"', 'LG27X0012')),
  used(item('Storage', 'SanDisk', 'SanDisk Extreme Portable SSD 2TB', 'SD2TB0099')),
];

async function fonts(): Promise<FontFiles> {
  const entries = await Promise.all(Object.entries(FONT_FILES).map(async ([key, file]) => [key, new Uint8Array(await readFile(join(publicDir, 'fonts', file)))]));
  return Object.fromEntries(entries) as FontFiles;
}
const template = async (ext: 'docx' | 'pdf') => new Uint8Array(await readFile(join(publicDir, 'legacy-templates', `nukhbawi.${ext}`)));

async function save(name: string, bytes: Uint8Array | Blob): Promise<void> {
  if (!outDir) return;
  await mkdir(outDir, { recursive: true });
  await writeFile(join(outDir, name), bytes instanceof Blob ? new Uint8Array(await bytes.arrayBuffer()) : bytes);
}

describe('legacy acknowledgement values', () => {
  it('prints one form for all items: type line, a serial per line, distinct brands, models, N/A for what is missing', () => {
    const values = legacyValues(form, { ...employee, department: '' }, FIVE.slice(0, 2));
    expect(values).toMatchObject({
      Date: ['12/05/2024'], Name: ['Bader Al-Hamdan'], Designation: ['IT Lead'], ContactNumber: ['+966501234567'], Department: ['N/A'], ID: ['1012345678'],
      'Item Type': ['Used (Laptop + Mouse)'], SerialNumber: ['C02XK1R2JGH5', 'N/A'], Brands: ['Apple'], ModelNumber: ['MacBook Pro 14" M3 / Magic Mouse'],
      Specification: ['MacBook Pro 14" M3', 'Magic Mouse'],
    });
    expect(legacyValues(form, employee, FIVE).Brands).toEqual(['Apple / LG / SanDisk']);
  });

  it('groups the type line by condition when the items differ', () => {
    const mixed = [{ ...FIVE[0]!, condition: 'new' as const }, FIVE[1]!];
    expect(legacyValues(form, employee, mixed)['Item Type']).toEqual(['New (Laptop) + Used (Mouse)']);
  });

  it('keeps the text around a placeholder and splits a value of several lines', () => {
    const values = legacyValues(form, employee, FIVE.slice(0, 2));
    expect(fillLine('{{ContactNumber}}+', values)).toEqual(['+966501234567']);
    expect(fillLine('+{{ContactNumber}}', values)).toEqual(['+966501234567']);
    expect(fillLine('{{ContactNumber}}+', { ...values, ContactNumber: ['0501234567'] })).toEqual(['0501234567+']);
    expect(fillLine('- {{SerialNumber}}', values)).toEqual(['- C02XK1R2JGH5', 'N/A']);
    expect(fillLine('Company', values)).toEqual(['Company']);
  });
});

describe('legacy acknowledgement documents', () => {
  it('builds a one-page PDF and a filled Word file with five items', async () => {
    const files = await fonts();
    const values = legacyValues(form, employee, FIVE);
    const layout = LEGACY_LAYOUT;
    const pdf = await buildLegacyPdf(values, layout, await template('pdf'), files, 'Legacy Acknowledgement');
    const loaded = await PDFDocument.load(pdf);
    expect(loaded.getPageCount()).toBe(1);
    expect(loaded.getPage(0).getWidth()).toBeCloseTo(layout.page[0], 0);

    const docx = await fillLegacyDocx(await template('docx'), values, layout);
    const xml = new PizZip(await docx.arrayBuffer()).file('word/document.xml')?.asText() ?? '';
    expect(xml).not.toContain('{{');
    expect(xml).toContain('C02XK1R2JGH5');
    expect(xml).toContain('Used (Laptop + Mouse + Keyboard + Monitor + Storage)');
    await save('legacy.pdf', pdf);
    await save('legacy.docx', docx);
  });
});
