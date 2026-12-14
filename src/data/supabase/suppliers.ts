import type { SuppliersApi } from '../source';
import { supabase, unwrap } from './client';
import { toSupplier, type SupplierRow } from './rows';

export const suppliers: SuppliersApi = {
  async list() {
    return unwrap(await supabase.from('suppliers').select('id, name').order('name').returns<SupplierRow[]>()).map(toSupplier);
  },
  async create(name) {
    return toSupplier(unwrap(await supabase.from('suppliers').insert({ name: name.trim() }).select('id, name').single<SupplierRow>()));
  },
  async rename(id, name) {
    return toSupplier(unwrap(await supabase.from('suppliers').update({ name: name.trim() }).eq('id', id).select('id, name').single<SupplierRow>()));
  },
  async remove(id) {
    const { error } = await supabase.rpc('trash_supplier', { p_supplier_id: id });
    if (error) throw new Error(error.message);
  },
};
