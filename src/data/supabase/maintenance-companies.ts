import type { MaintenanceCompaniesApi } from '../source';
import type { MaintenanceCompanyInput } from '../types';
import { supabase, unwrap } from './client';
import { toMaintenanceCompany, type MaintenanceCompanyRow } from './rows';

function columns(input: MaintenanceCompanyInput) {
  const row = { name_en: input.nameEn.trim(), name_ar: input.nameAr.trim(), mobile: input.mobile.trim(), email: input.email.trim() };
  if (!row.name_en) throw new Error('Enter the name in English.');
  return row;
}

export const maintenanceCompanies: MaintenanceCompaniesApi = {
  async list() {
    return unwrap(await supabase.from('maintenance_companies').select('*').order('name_en').returns<MaintenanceCompanyRow[]>()).map(toMaintenanceCompany);
  },
  async create(input) {
    return toMaintenanceCompany(unwrap(await supabase.from('maintenance_companies').insert(columns(input)).select('*').single<MaintenanceCompanyRow>()));
  },
  async update(id, input) {
    return toMaintenanceCompany(unwrap(await supabase.from('maintenance_companies').update(columns(input)).eq('id', id).select('*').single<MaintenanceCompanyRow>()));
  },
};
