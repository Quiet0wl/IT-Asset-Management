import type { CompaniesApi } from '../source';
import { fetchBuiltinLogo, isBuiltinLogo } from '../builtin-logo';
import { supabase, unwrap } from './client';
import { companyColumns, toCompany, type CompanyRow } from './rows';
import { BRANDING_BUCKET, downloadFile, fileExtension, removeFile, uploadFile } from './storage';

async function patch(id: string, columns: Partial<CompanyRow>) {
  return toCompany(unwrap(await supabase.from('companies').update(columns).eq('id', id).select('*').single<CompanyRow>()));
}

async function currentLogoPath(id: string): Promise<string | null> {
  const { data } = await supabase.from('companies').select('logo_path').eq('id', id).maybeSingle<Pick<CompanyRow, 'logo_path'>>();
  return data?.logo_path ?? null;
}

async function dropStoredLogo(path: string | null): Promise<void> {
  if (path && !isBuiltinLogo(path)) await removeFile(BRANDING_BUCKET, path).catch(() => undefined);
}

export const companies: CompaniesApi = {
  async list() {
    return unwrap(await supabase.from('companies').select('*').order('sort_order').returns<CompanyRow[]>()).map(toCompany);
  },
  async update(id, input) {
    return patch(id, companyColumns(input));
  },
  async uploadLogo(id, file) {
    const path = `${id}/logo-${Date.now()}.${fileExtension(file)}`;
    await uploadFile(BRANDING_BUCKET, path, file, file.type);
    const previous = await currentLogoPath(id);
    let company;
    try {
      company = await patch(id, { logo_path: path });
    } catch (err) {
      await removeFile(BRANDING_BUCKET, path).catch(() => undefined);
      throw err;
    }
    await dropStoredLogo(previous);
    return company;
  },
  async removeLogo(id) {
    const previous = await currentLogoPath(id);
    const company = await patch(id, { logo_path: null });
    await dropStoredLogo(previous);
    return company;
  },
  async logoFile(company) {
    if (!company.logoPath) return null;
    if (isBuiltinLogo(company.logoPath)) return fetchBuiltinLogo(company.logoPath);
    return downloadFile(BRANDING_BUCKET, company.logoPath);
  },
};
