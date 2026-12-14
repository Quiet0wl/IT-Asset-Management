import type { MaintenanceApi } from '../source';
import { supabase, unwrap } from './client';
import { toItem, toMaintenanceCase, type ItemRow, type MaintenanceRow } from './rows';
import { CUSTODY_BUCKET, fileExtension, removeFile, uploadFile } from './storage';

async function rpcCase(fn: string, args: Record<string, unknown>) {
  return toMaintenanceCase(unwrap(await supabase.rpc(fn, args)) as MaintenanceRow);
}

async function withCaseFile(caseId: string, name: 'quotation' | 'invoice', file: File, save: (path: string) => Promise<ReturnType<typeof toMaintenanceCase>>) {
  const current = unwrap(await supabase.from('maintenance_cases').select('company_id, quotation_path, invoice_path').eq('id', caseId)
    .single<Pick<MaintenanceRow, 'company_id' | 'quotation_path' | 'invoice_path'>>());
  const path = `${current.company_id}/maintenance/${caseId}/${name}-${Date.now()}.${fileExtension(file)}`;
  await uploadFile(CUSTODY_BUCKET, path, file, file.type);
  try {
    const saved = await save(path);
    const before = name === 'quotation' ? current.quotation_path : current.invoice_path;
    if (before) await removeFile(CUSTODY_BUCKET, before).catch(() => undefined);
    return saved;
  } catch (err) {
    await removeFile(CUSTODY_BUCKET, path).catch(() => undefined);
    throw err;
  }
}

export const maintenance: MaintenanceApi = {
  async list(companyId) {
    const result = await supabase.from('maintenance_cases').select('*').eq('company_id', companyId).is('closed_on', null).order('entered_on').returns<MaintenanceRow[]>();
    return unwrap(result).map(toMaintenanceCase);
  },
  async listInvoiced() {
    return unwrap(await supabase.from('maintenance_cases').select('*').not('invoice_path', 'is', null).order('closed_on', { ascending: false }).returns<MaintenanceRow[]>()).map(toMaintenanceCase);
  },
  async listForItem(itemId) {
    return unwrap(await supabase.from('maintenance_cases').select('*').eq('item_id', itemId).order('created_at', { ascending: false }).returns<MaintenanceRow[]>()).map(toMaintenanceCase);
  },
  enter: (input) => rpcCase('maintenance_enter', {
    p_item_id: input.itemId, p_problem: input.problem, p_maintenance_company_id: input.maintenanceCompanyId, p_temporary_item_id: input.temporaryItemId,
  }),
  saveQuotation: (caseId, input) => withCaseFile(caseId, 'quotation', input.file, (path) => rpcCase('maintenance_quotation', { p_case_id: caseId, p_file_path: path, p_cost: input.cost })),
  saveInvoice: (caseId, input) => withCaseFile(caseId, 'invoice', input.file, (path) =>
    rpcCase('maintenance_invoice', { p_case_id: caseId, p_file_path: path, p_cost: input.cost, p_paid_by: input.paidBy })),
  approveRepair: (caseId) => rpcCase('maintenance_approve_repair', { p_case_id: caseId }),
  moveTo: (caseId, list) => rpcCase('maintenance_move', { p_case_id: caseId, p_list: list }),
  markCameBack: (caseId) => rpcCase('maintenance_came_back', { p_case_id: caseId }),
  backToStock: (caseId) => rpcCase('maintenance_to_stock', { p_case_id: caseId }),
  async returnTemporary(itemId) {
    return toItem(unwrap(await supabase.rpc('return_temporary_item', { p_item_id: itemId })) as ItemRow);
  },
};
