import type { ImportApi } from '../source';
import type { ImportDocumentResult, ImportEmployeesResult, ItemInput } from '../types';
import { supabase, unwrap } from './client';
import { CUSTODY_BUCKET, PDF_TYPE, uploadFile } from './storage';

const itemJson = (input: ItemInput) => ({
  kind: input.kind, category: input.category, name: input.name, brand: input.brand, model: input.model, serial: input.serial,
  condition: input.condition, rating: input.rating, color: input.color, notes: input.notes,
});

interface DocumentRow {
  form_id: string; number: string; form_created: boolean; items_created: number; items_linked: number; items_existing: number;
  skipped: Array<{ item: string; reason: string }>;
}

const storageName = (name: string) => name.normalize('NFKD').replace(/[^A-Za-z0-9._-]+/g, '_');

export const imports: ImportApi = {
  async begin() {
    return unwrap(await supabase.rpc('import_begin')) as number;
  },
  async finish(batch) {
    const { error } = await supabase.rpc('import_finish', { p_batch: batch });
    if (error) throw new Error(error.message);
  },
  async employees(rows) {
    const result = await supabase.rpc('import_employees', {
      p_rows: rows.map(({ companyId, input }) => ({
        company_id: companyId, employee_number: input.employeeNumber, name: input.name, email: input.email, phone: input.phone,
        national_id: input.nationalId, position: input.position, position_ar: input.positionAr ?? '', department_number: input.departmentNumber ?? '',
        department: input.department, job: input.job ?? '', joined_on: input.joinedOn, manager_name: input.managerName,
      })),
    });
    return unwrap(result) as ImportEmployeesResult;
  },
  async legacyDocument(document) {
    let path: string | null = null;
    if (document.signed) {
      if (!document.file || !document.sourceFile) throw new Error('A signed document needs its PDF');
      path = `${document.companyId}/import/${storageName(document.sourceFile)}`;
      await uploadFile(CUSTODY_BUCKET, path, document.file, PDF_TYPE, true);
    }
    const row = unwrap(await supabase.rpc('import_legacy_document', {
      p_company_id: document.companyId,
      p_employee_number: document.employeeNumber,
      p_issued_on: document.issuedOn,
      p_signed: document.signed,
      p_source_file: document.sourceFile,
      p_file_path: path,
      p_lines: document.items.map((line) => ({ item: itemJson(line.input), ack_condition: line.ackCondition, ordinal: line.ordinal })),
    })) as DocumentRow;
    const result: ImportDocumentResult = {
      formId: row.form_id, number: row.number, formCreated: row.form_created, itemsCreated: row.items_created,
      itemsLinked: row.items_linked, itemsExisting: row.items_existing, skipped: row.skipped,
    };
    return result;
  },
  async assignedItem(item) {
    const row = unwrap(await supabase.rpc('import_assigned_item', {
      p_company_id: item.companyId, p_employee_number: item.employeeNumber, p_item: itemJson(item.input), p_ordinal: item.ordinal, p_on: item.assignedOn,
    })) as { created: boolean; reason: string | null };
    return { created: row.created, reason: row.reason };
  },
  async stockItem(item) {
    const row = unwrap(await supabase.rpc('import_stock_item', { p_company_id: item.companyId, p_item: { ...itemJson(item.input), supplier: item.supplier }, p_ordinal: item.ordinal })) as { created: boolean };
    return { created: row.created };
  },
};
