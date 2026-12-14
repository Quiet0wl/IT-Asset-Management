import { describe, expect, it } from 'vitest';
import { applyFilters, filterOptions, matchesSearch, NO_VALUE, searchText, type FilterColumn } from './list-filters';

interface Row { type: string; brand: string; state: string; notes: string }
const rows: Row[] = [
  { type: 'Laptop', brand: 'Apple', state: 'Assigned', notes: 'Screen replaced in March' },
  { type: 'Laptop', brand: 'dell', state: 'In stock', notes: '' },
  { type: 'Mouse', brand: '', state: 'In stock', notes: 'Spare' },
];
const type: FilterColumn<Row> = { key: 'type', label: 'Type', value: (r) => r.type };
const brand: FilterColumn<Row> = { key: 'brand', label: 'Brand', value: (r) => r.brand, emptyLabel: 'Unbranded' };
const state: FilterColumn<Row> = { key: 'state', label: 'State', value: (r) => r.state, order: ['In stock', 'Assigned'] };
const text = (r: Row) => searchText(r.type, r.brand, r.state, r.notes);

describe('list filters', () => {
  it('offers the values in use, in order, with an entry for rows without a value', () => {
    expect(filterOptions(rows, type).map((o) => o.label)).toEqual(['Any type', 'Laptop', 'Mouse']);
    expect(filterOptions(rows, brand)).toEqual([
      { value: '', label: 'Any brand' }, { value: 'Apple', label: 'Apple' }, { value: 'dell', label: 'dell' }, { value: NO_VALUE, label: 'Unbranded' },
    ]);
    expect(filterOptions(rows, state).map((o) => o.label)).toEqual(['Any state', 'In stock', 'Assigned']);
    expect(filterOptions(rows, type, 'Monitor').map((o) => o.value)).toContain('Monitor');
  });

  it('combines filters, and finds rows without a value', () => {
    expect(applyFilters(rows, [type, brand, state], { type: 'Laptop', state: 'In stock' }, '', text)).toEqual([rows[1]]);
    expect(applyFilters(rows, [type, brand, state], { brand: NO_VALUE }, '', text)).toEqual([rows[2]]);
    expect(applyFilters(rows, [type, brand, state], {}, '', text)).toHaveLength(3);
  });

  it('filters by the stored value whatever it reads as: values that read the same are one choice', () => {
    const words: Record<string, string> = { Monitor: 'SCREEN', Screen: 'SCREEN', Laptop: 'PORTABLE' };
    const kinds: Row[] = [{ ...rows[0]!, type: 'Monitor' }, { ...rows[1]!, type: 'Screen' }, { ...rows[2]!, type: 'Laptop' }];
    const local: FilterColumn<Row> = { ...type, shown: (value) => words[value] ?? value };
    expect(filterOptions(kinds, local)).toEqual([{ value: '', label: 'Any type' }, { value: 'Laptop', label: 'PORTABLE' }, { value: 'Monitor', label: 'SCREEN' }]);
    expect(filterOptions(kinds, local, 'Screen').map((o) => o.value)).toEqual(['', 'Laptop', 'Screen']);
    expect(applyFilters(kinds, [local], { type: 'Monitor' }, '', text)).toEqual([kinds[0], kinds[1]]);
    expect(applyFilters(kinds, [type], { type: 'Monitor' }, '', text)).toEqual([kinds[0]]);
  });

  it('searches every field, shown or not, and needs every word', () => {
    expect(applyFilters(rows, [type], {}, 'march', text)).toEqual([rows[0]]);
    expect(applyFilters(rows, [type], { type: 'Laptop' }, 'stock', text)).toEqual([rows[1]]);
    expect(matchesSearch(text(rows[0]!), 'apple LAPTOP')).toBe(true);
    expect(matchesSearch(text(rows[0]!), 'apple mouse')).toBe(false);
  });
});
