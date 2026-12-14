import type { CustodyApi } from '../source';
import { ensure, supabase, unwrap } from './client';
import { items } from './items';
import { toCustodyForm, toCustodyItem, type CustodyFormRow, type CustodyItemRow } from './rows';
import { CUSTODY_BUCKET, PDF_TYPE, downloadFile, fileExtension, removeFile, signedUrl, uploadFile } from './storage';

async function patch(id: string, columns: Partial<CustodyFormRow>) {
  return toCustodyForm(unwrap(await supabase.from('custody_forms').update(columns).eq('id', id).select('*').single<CustodyFormRow>()));
}

async function getForm(id: string): Promise<CustodyFormRow> {
  return unwrap(await supabase.from('custody_forms').select('*').eq('id', id).single<CustodyFormRow>());
}

async function rpcForm(fn: string, args: Record<string, unknown>) {
  const result = await supabase.rpc(fn, args);
  return toCustodyForm(unwrap(result) as CustodyFormRow);
}

export const custody: CustodyApi = {
  async list(companyId) {
    return unwrap(await supabase.from('custody_forms').select('*').eq('company_id', companyId).order('created_at', { ascending: false }).returns<CustodyFormRow[]>()).map(toCustodyForm);
  },
  async listForEmployee(employeeId) {
    return unwrap(await supabase.from('custody_forms').select('*').eq('employee_id', employeeId).order('created_at', { ascending: false }).returns<CustodyFormRow[]>()).map(toCustodyForm);
  },
  async get(id) {
    const { data, error } = await supabase.from('custody_forms').select('*').eq('id', id).maybeSingle<CustodyFormRow>();
    if (error) throw new Error(error.message);
    return data ? toCustodyForm(data) : null;
  },
  async listItems(companyId) {
    const result = await supabase
      .from('custody_items')
      .select('*, custody_forms!custody_items_custody_form_id_fkey!inner(company_id)')
      .eq('custody_forms.company_id', companyId)
      .returns<Array<CustodyItemRow & { custody_forms: unknown }>>();
    return unwrap(result).map(toCustodyItem);
  },
  async itemsOf(formId) {
    const lines = unwrap(await supabase.from('custody_items').select('item_id').eq('custody_form_id', formId).returns<Array<{ item_id: string }>>());
    return lines.length ? items.listByIds(lines.map((line) => line.item_id)) : [];
  },
  create: (input) => rpcForm('create_custody_form', {
    p_employee_id: input.employeeId,
    p_items: input.items.map((line) => ({ item_id: line.itemId, condition: line.condition })),
    p_issued_on: input.issuedOn,
    p_notes: input.notes,
  }),
  createReturn: (input) => rpcForm('create_return', {
    p_employee_id: input.employeeId, p_item_ids: input.itemIds, p_issued_on: input.issuedOn, p_notes: input.notes, p_kind: 'return', p_conditions: input.conditions ?? null,
  }),
  createClearance: (input) => rpcForm('create_return', {
    p_employee_id: input.employeeId, p_item_ids: [], p_issued_on: input.issuedOn, p_notes: input.notes, p_kind: 'clearance',
  }),
  async createTransfer(input) {
    const result = await supabase.rpc('create_transfer', {
      p_item_ids: input.itemIds, p_to_employee_id: input.toEmployeeId, p_issued_on: input.issuedOn, p_notes: input.notes,
    });
    const [acknowledgement] = (unwrap(result) as CustodyFormRow[]).map(toCustodyForm);
    if (!acknowledgement) throw new Error('The acknowledgement of the transfer was not created');
    return acknowledgement;
  },
  async takeBack(items, on) {
    ensure(await supabase.rpc('take_back_items', {
      p_item_ids: items.map((line) => line.itemId), p_on: on, p_conditions: Object.fromEntries(items.map((line) => [line.itemId, line.condition])),
    }));
  },
  createCompanyTransfer: (input) => rpcForm('create_company_transfer', {
    p_employee_id: input.employeeId, p_to_company_id: input.toCompanyId, p_issued_on: input.issuedOn, p_notes: input.notes,
  }),
  async saveGenerated(id, file) {
    const form = await getForm(id);
    const path = `${form.company_id}/${id}/generated-${Date.now()}.pdf`;
    await uploadFile(CUSTODY_BUCKET, path, file, PDF_TYPE);
    try {
      const updated = await patch(id, { generated_path: path, status: form.status === 'draft' ? 'generated' : form.status });
      if (form.generated_path) await removeFile(CUSTODY_BUCKET, form.generated_path).catch(() => undefined);
      return updated;
    } catch (err) {
      await removeFile(CUSTODY_BUCKET, path).catch(() => undefined);
      throw err;
    }
  },
  async uploadSigned(id, file, signedOn) {
    const form = await getForm(id);
    const path = `${form.company_id}/${id}/signed-${Date.now()}.${fileExtension(file)}`;
    await uploadFile(CUSTODY_BUCKET, path, file, file.type);
    try {
      return await rpcForm('sign_document', { p_form_id: id, p_file_path: path, p_signed_on: signedOn });
    } catch (err) {
      await removeFile(CUSTODY_BUCKET, path).catch(() => undefined);
      throw err;
    }
  },
  async intake(input) {
    const { data: employee, error } = await supabase.from('employees').select('company_id').eq('id', input.employeeId).single<{ company_id: string }>();
    if (error) throw new Error(error.message);
    const path = `${employee.company_id}/uploads/${crypto.randomUUID()}.${fileExtension(input.file)}`;
    await uploadFile(CUSTODY_BUCKET, path, input.file, input.file.type);
    const result = await supabase.rpc('intake_custody', {
      p_employee_id: input.employeeId,
      p_issued_on: input.issuedOn,
      p_signed: input.signed,
      p_file_path: path,
      p_lines: input.lines.map((line) => ({
        action: line.action,
        item_id: line.itemId ?? null,
        link_source: line.linkSource ?? 'manual',
        new_item: line.newItem ?? null,
      })),
      p_intake: input.intake,
      p_needs_review: input.needsReview,
      p_notes: input.notes,
    });
    if (result.error) {
      await removeFile(CUSTODY_BUCKET, path).catch(() => undefined);
      throw new Error(result.error.message);
    }
    return toCustodyForm(result.data as CustodyFormRow);
  },
  cancel: (id, destinations) => rpcForm('cancel_document', { p_form_id: id, p_destinations: destinations ?? null }),
  async replaceSigned(id, file) {
    const form = await getForm(id);
    const path = `${form.company_id}/${id}/signed-${Date.now()}.${fileExtension(file)}`;
    await uploadFile(CUSTODY_BUCKET, path, file, file.type);
    try {
      const updated = await rpcForm('replace_signed_copy', { p_form_id: id, p_file_path: path });
      if (form.signed_path) await removeFile(CUSTODY_BUCKET, form.signed_path).catch(() => undefined);
      return updated;
    } catch (err) {
      await removeFile(CUSTODY_BUCKET, path).catch(() => undefined);
      throw err;
    }
  },
  async removeSigned(id) {
    const form = await getForm(id);
    const updated = await rpcForm('unsign_document', { p_form_id: id });
    if (form.signed_path) await removeFile(CUSTODY_BUCKET, form.signed_path).catch(() => undefined);
    return updated;
  },
  async remove(id, destinations) {
    ensure(await supabase.rpc('trash_document', { p_form_id: id, p_destinations: destinations ?? null }));
  },
  async oldNumbers() {
    const rows = unwrap(await supabase.from('custody_old_numbers').select('form_id, number').returns<Array<{ form_id: string; number: string }>>());
    return Object.fromEntries(rows.map((row) => [row.form_id, row.number]));
  },
  async resolveReview(id) {
    return patch(id, { needs_review: false });
  },
  async update(id, input) {
    const columns: Partial<CustodyFormRow> = {};
    if (input.notes !== undefined) columns.notes = input.notes;
    if (input.issuedOn !== undefined) columns.issued_on = input.issuedOn;
    return patch(id, columns);
  },
  fileUrl: (path) => signedUrl(CUSTODY_BUCKET, path),
  download: (path) => downloadFile(CUSTODY_BUCKET, path),
};
