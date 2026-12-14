import type { ItemsApi } from '../source';
import { chunks, rowsOf, supabase, unwrap } from './client';
import { itemColumns, toItem, type ItemRow } from './rows';

export const itemsSeen = () => rowsOf('items_seen');

async function readItem(id: string) {
  return toItem(unwrap(await itemsSeen().eq('id', id).single<ItemRow>()));
}

async function patch(id: string, columns: Partial<ItemRow>) {
  if (!unwrap(await supabase.from('items').update(columns).eq('id', id).select('id').returns<Array<{ id: string }>>()).length) throw new Error('You cannot do this.');
  return readItem(id);
}

async function readItems(ids: string[]) {
  const groups = await Promise.all(chunks([...new Set(ids)]).map(async (group) =>
    unwrap(await itemsSeen().in('id', group).returns<ItemRow[]>())));
  return groups.flat().map(toItem);
}

export async function openElsewhere<T extends { items: { company_id: string | null } }>(companyId: string, columns: string): Promise<T[]> {
  const rows = unwrap(await supabase.from('assignments').select(`${columns}, employees!inner(company_id)`).is('returned_on', null).eq('employees.company_id', companyId).returns<T[]>());
  return rows.filter((row) => row.items.company_id !== companyId);
}

export const items: ItemsApi = {
  async list(companyId) {
    return unwrap(await itemsSeen().eq('company_id', companyId).order('created_at', { ascending: false }).returns<ItemRow[]>()).map(toItem);
  },
  async listWithoutCompany() {
    return unwrap(await itemsSeen().is('company_id', null).is('supplier_id', null).order('created_at', { ascending: false }).returns<ItemRow[]>()).map(toItem);
  },
  async listUnpaid() {
    return unwrap(await itemsSeen().is('company_id', null).not('supplier_id', 'is', null).order('created_at', { ascending: false }).returns<ItemRow[]>()).map(toItem);
  },
  async listIncoming(companyId) {
    return readItems((await openElsewhere<{ items: { id: string; company_id: string | null } }>(companyId, 'items!inner(id, company_id)')).map((row) => row.items.id));
  },
  async get(id) {
    const { data, error } = await itemsSeen().eq('id', id).maybeSingle<ItemRow>();
    if (error) throw new Error(error.message);
    return data ? toItem(data) : null;
  },
  listByIds: readItems,
  async findBySerialKeys(keys) {
    if (!keys.length) return [];
    return unwrap(await itemsSeen().in('serial_key', keys).returns<ItemRow[]>()).map(toItem);
  },
  async create(companyId, input, source = 'manual') {
    const row = { company_id: companyId, source, ...itemColumns(input) };
    return readItem(unwrap(await supabase.from('items').insert(row).select('id').single<{ id: string }>()).id);
  },
  async createMany(companyId, inputs, source = 'import') {
    if (!inputs.length) return [];
    const rows = inputs.map((input) => ({ company_id: companyId, source, ...itemColumns(input) }));
    return readItems(unwrap(await supabase.from('items').insert(rows).select('id').returns<Array<{ id: string }>>()).map((row) => row.id));
  },
  async update(id, input) {
    return patch(id, itemColumns(input));
  },
  async setKind(id, kind) {
    return patch(id, { kind });
  },
  async setCompany(id, companyId) {
    return toItem(unwrap(await supabase.rpc('set_item_company', { p_item_id: id, p_company_id: companyId })) as ItemRow);
  },
  async returnToUnpaidStock(id) {
    return toItem(unwrap(await supabase.rpc('return_to_unpaid_stock', { p_item_id: id })) as ItemRow);
  },
  async setRetired(id, retired) {
    return toItem(unwrap(await supabase.rpc('retire_item', { p_item_id: id, p_retired: retired })) as ItemRow);
  },
  async remove(id) {
    const { error } = await supabase.rpc('trash_item', { p_item_id: id });
    if (error) throw new Error(error.message);
  },
};
