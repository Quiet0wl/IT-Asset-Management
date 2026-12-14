import { describe, expect, it } from 'vitest';
import type { Item } from '@/data/types';
import { ownStockMatch } from './own-stock';

const item = (id: string, type: string, model: string, specs = '', kind: Item['kind'] = 'device'): Item => ({
  id, companyId: 'co', supplierId: null, kind, category: type, name: model, brand: '', model, serial: id, specs, condition: 'used', rating: '', color: '',
  status: 'in_stock', source: 'manual', notes: '', createdAt: '', updatedAt: '',
});
const ids = (items: Item[]) => items.map((it) => it.id);

describe('the own-stock check', () => {
  const picked = item('x', 'Laptop', 'MacBook Pro 14" M4', '24 GB, 1 TB');
  const own = [
    item('same-a', 'Laptop', 'MacBook Pro 14" M4', '16 GB, 512 GB'),
    item('same-b', 'laptop', 'macbook pro 14 m4', '24 GB, 1 TB'),
    item('other', 'Laptop', 'MacBook Air 13" M3', '16 GB, 256 GB'),
    item('monitor', 'Monitor', 'LG 27UP850', '', 'accessory'),
  ];

  it('finds the same model whatever its memory and storage, and suggests nothing else then', () => {
    expect(ownStockMatch(picked, own, false)).toMatchObject({ same: [{ id: 'same-a' }, { id: 'same-b' }], otherSizes: [], similar: [] });
  });

  it('also requires the same memory and storage when asked to match them', () => {
    const match = ownStockMatch(picked, own, true);
    expect(ids(match.same)).toEqual(['same-b']);
    const loose = ownStockMatch(picked, own.filter((it) => it.id !== 'same-b'), true);
    expect(ids(loose.same)).toEqual([]);
    expect(ids(loose.otherSizes)).toEqual(['same-a']);
    expect(ids(loose.similar)).toEqual(['other']);
  });

  it('suggests items of the same type when no own item is the same model', () => {
    expect(ownStockMatch(picked, [own[2]!, own[3]!], false)).toMatchObject({ same: [], otherSizes: [], similar: [{ id: 'other' }] });
  });

  it('finds nothing same or similar among other types', () => {
    expect(ownStockMatch(picked, [own[3]!], false)).toEqual({ same: [], otherSizes: [], similar: [] });
    expect(ownStockMatch(picked, [], false)).toEqual({ same: [], otherSizes: [], similar: [] });
  });

  it('compares an item recorded without a model by its name', () => {
    const mouse = { ...item('m1', 'Mouse', '', '', 'accessory'), name: 'Magic Mouse' };
    const spare = { ...item('m2', 'Mouse', '', '', 'accessory'), name: 'magic mouse' };
    expect(ids(ownStockMatch(mouse, [spare], false).same)).toEqual(['m2']);
  });
});
