import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { Company, CustodyForm, Employee, Item } from '@/data/types';
import { documentData } from './document-data';
import { FONT_FILES, type FontFiles } from './fonts';
import { buildDocumentDocx } from './word/build-docx';
import { extractText } from '../intake/extract-text';
import { findSerials } from '../intake/find-serials';

const publicDir = fileURLToPath(new URL('../../../../public/', import.meta.url));

const company: Company = { id: 'co', name: 'Lamsa', code: 'LAMSA', color: '#666666', sortOrder: 1, logoPath: null, legalName: 'شركة لمسة للتصميم' };
const employee: Employee = {
  id: 'e', companyId: 'co', name: 'Areej Al-Mutlaq', employeeNumber: 'LS-0101', email: 'sara@example.com', phone: '0501234567', nationalId: '1098765432', department: 'IT',
  position: 'IT Manager', managerName: 'Waleed Al-Saif', managerNumber: '', positionAr: '', departmentNumber: '', job: '', status: 'active', joinedOn: null, leftOn: null, hrInactive: false, hrInactiveOn: null, createdAt: '', updatedAt: '',
};
const item = (id: string, name: string, serial: string): Item => ({
  id, companyId: 'co', supplierId: null, kind: 'device', category: '', name, brand: 'Apple', model: 'A1', serial, specs: '16 GB', condition: 'used', rating: '', color: '',
  status: 'assigned', source: 'manual', notes: '', createdAt: '', updatedAt: '',
});
const form: CustodyForm = {
  id: 'f', companyId: 'co', employeeId: 'e', employeeName: employee.name, number: 'LAMSA-2026-0031', kind: 'acknowledgement', status: 'draft', origin: 'generated',
  issuedOn: '2026-03-12', generatedPath: null, signedPath: null, signedOn: null, needsReview: false, intake: null, notes: '', linkedFormId: null,
  cancelledNumber: null, supersededByFormId: null, fromCompanyId: null, sourceFile: null, fromImport: false, imported: false, createdAt: '', updatedAt: '',
};

async function fonts(): Promise<FontFiles> {
  const entries = await Promise.all(Object.entries(FONT_FILES).map(async ([key, file]) => [key, new Uint8Array(await readFile(join(publicDir, 'fonts', file)))]));
  return Object.fromEntries(entries) as FontFiles;
}

describe('Word acknowledgement round trip', () => {
  it('builds the document with embedded fonts and the intake reads the serials back', async () => {
    const items = [{ item: item('a', 'MacBook Pro 14', 'C02XK1R2JGH5'), condition: 'new' as const }, { item: item('b', 'Magic Mouse', 'MM2X7Q4R9'), condition: 'used' as const }];
    const data = documentData(form, employee, company, items);
    expect(data.items[1]).toEqual({ index: 2, type: 'Magic Mouse', brand: 'Apple', spec: 'A1, 16 GB', serial: 'MM2X7Q4R9', condition: 'Used', qty: 1 });
    const docx = await buildDocumentDocx(data, { accent: company.color, companyName: company.name, logo: null }, await fonts());
    expect(docx.size).toBeGreaterThan(300_000);

    const { text, method } = await extractText(new File([docx], 'LAMSA-2026-0031.docx'), () => undefined);
    expect(method).toBe('docx');
    expect(text).toContain('Areej Al-Mutlaq');
    expect(text).toContain('LS-0101');
    expect(text).toContain('LAMSA-2026-0031');
    expect(text).toContain('12/03/2026');
    expect(text).toContain('Magic Mouse');
    expect(text).toContain('ASSET ACKNOWLEDGEMENT');

    const { serials, fields } = findSerials(text);
    expect(serials.map((s) => s.key)).toEqual(expect.arrayContaining(['C02XK1R2JGH5', 'MM2X7Q4R9']));
    expect(serials.map((s) => s.key)).not.toContain('LAMSA20260031');
    expect(fields.name).toBe('Areej Al-Mutlaq');
    expect(fields.employeeNumber).toBe('LS-0101');
    expect(fields.id).toBe('1098765432');
    expect(fields.date).toBe('12/03/2026');
    expect(fields.custodyNumber).toBe('LAMSA-2026-0031');
  });
});
