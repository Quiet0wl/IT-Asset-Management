import { beforeEach, describe, expect, it } from 'vitest';
import type { DataSource } from '@/data/source';
import type { Company, Item } from '@/data/types';
import { createMemorySource } from './index';

const company: Company = { id: 'co-1', name: 'Nukhbawi', code: 'NUKHBAWI', color: '#666666', sortOrder: 1, logoPath: null, legalName: '' };
const ts = '2026-01-01T00:00:00.000Z';
const item: Item = { id: 'i-1', companyId: 'co-1', supplierId: null, kind: 'device', category: 'Laptop', name: 'Laptop A', brand: '', model: '', serial: 'ZZSER1', specs: '', condition: 'used', rating: '', color: '', status: 'in_stock', source: 'manual', notes: 'Own notes', createdAt: ts, updatedAt: ts };

describe('memory data source: IT notes', () => {
  let db: DataSource;
  beforeEach(async () => {
    db = createMemorySource({ companies: [company], employees: [], items: [item], assignments: [], custodyForms: [], custodyItems: [], activity: [], users: [] });
    await db.auth.signIn('admin@example.com', 'secret12');
    await db.auth.setDemoRole!('admin');
  });

  it('writes, changes and removes a note, apart from the item\'s own notes', async () => {
    await db.itNotes.set('i-1', '  Battery swelling  ');
    expect(await db.itNotes.list()).toEqual({ 'i-1': 'Battery swelling' });
    await db.itNotes.set('i-1', 'Battery replaced');
    expect(await db.itNotes.list()).toEqual({ 'i-1': 'Battery replaced' });
    expect((await db.items.get('i-1'))?.notes).toBe('Own notes');
    await db.itNotes.set('i-1', '');
    expect(await db.itNotes.list()).toEqual({});
  });

  it('is for IT users only', async () => {
    await db.itNotes.set('i-1', 'IT only');
    for (const role of ['viewer', 'procurement_manager', 'procurement'] as const) {
      await db.auth.setDemoRole!(role);
      expect(await db.itNotes.list()).toEqual({});
      await expect(db.itNotes.set('i-1', 'changed')).rejects.toThrow(/cannot do this/);
    }
  });
});
