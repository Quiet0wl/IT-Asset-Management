import { beforeEach, describe, expect, it } from 'vitest';
import type { DataSource } from '@/data/source';
import type { Company } from '@/data/types';
import { createMemorySource } from './index';

const company = (id: string, name: string): Company => ({ id, name, code: name.toUpperCase(), color: '#666666', sortOrder: 1, logoPath: null, legalName: '' });
const pdf = (name: string, text = 'sample') => new File([text], name, { type: 'application/pdf' });

describe('memory data source: company documents', () => {
  let db: DataSource;
  beforeEach(async () => {
    db = createMemorySource({ companies: [company('co-1', 'Nukhbawi')], employees: [], items: [], assignments: [], custodyForms: [], custodyItems: [], activity: [], users: [] });
    await db.auth.signIn('admin@example.com', 'secret12');
    await db.auth.setDemoRole!('admin');
  });

  it('uploads, replaces and deletes a document, with its file', async () => {
    const first = await db.companyDocuments.upload('co-1', 'vat_certificate', pdf('Nukhbawi.pdf', 'first'));
    expect(first).toMatchObject({ companyId: 'co-1', kind: 'vat_certificate', fileName: 'Nukhbawi.pdf', contentType: 'application/pdf', sizeBytes: 5 });
    const second = await db.companyDocuments.upload('co-1', 'vat_certificate', new File(['image'], 'Nukhbawi VAT.jpg', { type: 'image/jpeg' }));
    expect((await db.companyDocuments.list()).map((d) => d.fileName)).toEqual(['Nukhbawi VAT.jpg']);
    expect(await (await db.companyDocuments.download(second)).text()).toBe('image');
    await expect(db.companyDocuments.download(first)).rejects.toThrow(/not found/);
    await db.companyDocuments.remove('co-1', 'vat_certificate');
    expect(await db.companyDocuments.list()).toEqual([]);
  });

  it('refuses a file that is not a PDF or an image', async () => {
    await expect(db.companyDocuments.upload('co-1', 'national_address', new File(['x'], 'notes.txt'))).rejects.toThrow(/Not a PDF or an image/);
  });

  it('follows the Files permissions: the Viewer views them, the procurement roles do not see them, only IT changes them', async () => {
    const document = await db.companyDocuments.upload('co-1', 'commercial_registration', pdf('Nukhbawi.pdf'));
    await db.auth.setDemoRole!('viewer');
    expect(await db.companyDocuments.list()).toHaveLength(1);
    expect(await db.companyDocuments.download(document)).toBeInstanceOf(Blob);
    for (const role of ['viewer', 'procurement_manager', 'procurement'] as const) {
      await db.auth.setDemoRole!(role);
      await expect(db.companyDocuments.upload('co-1', 'commercial_registration', pdf('x.pdf'))).rejects.toThrow(/cannot do this/);
      await expect(db.companyDocuments.remove('co-1', 'commercial_registration')).rejects.toThrow(/cannot do this/);
    }
    for (const role of ['procurement_manager', 'procurement'] as const) {
      await db.auth.setDemoRole!(role);
      expect(await db.companyDocuments.list()).toEqual([]);
      await expect(db.companyDocuments.download(document)).rejects.toThrow(/not found/);
    }
  });
});
