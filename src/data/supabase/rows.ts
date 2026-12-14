import type {
  ActivityEntry, Assignment, Company, CompanyDocument, CompanyPatch, CustodyForm, CustodyItem, Employee, EmployeeInput, IntakeSummary, Item, ItemInput, ItDocument,
  MaintenanceCase, MaintenanceCompany, Profile, Supplier,
} from '../types';

export interface CompanyRow {
  id: string; name: string; code: string; color: string; sort_order: number; logo_path: string | null; legal_name: string;
}
export interface CompanyDocumentRow {
  company_id: string; kind: CompanyDocument['kind']; file_path: string; file_name: string; content_type: string; size_bytes: number; uploaded_at: string;
}
export interface ProfileRow { user_id: string; email: string; display_name: string; position: string; role: Profile['role']; is_owner: boolean; must_change_password: boolean; language: Profile['language'] }
export interface EmployeeRow {
  id: string; company_id: string; name: string; employee_number: string; email: string; phone: string; national_id: string; department: string;
  position: string; position_ar: string; department_number: string; job: string; manager_name: string; manager_number: string; status: Employee['status']; joined_on: string | null; left_on: string | null;
  hr_inactive: boolean; hr_inactive_on: string | null; created_at: string; updated_at: string;
}
export interface SupplierRow { id: string; name: string }
export interface ItemRow {
  id: string; company_id: string | null; supplier_id: string | null; kind: Item['kind']; category: string; name: string; brand: string; model: string;
  serial: string | null; specs: string; condition: Item['condition']; rating: string; color: string; status: Item['status']; source: Item['source'];
  notes: string; created_at: string; updated_at: string;
}
export interface AssignmentRow {
  id: string; item_id: string; employee_id: string | null; employee_name: string; custody_form_id: string | null; assigned_on: string; returned_on: string | null;
  condition_out: Assignment['conditionOut']; condition_in: Assignment['conditionIn']; return_reason: Assignment['returnReason']; created_at: string;
}
export interface CustodyFormRow {
  id: string; company_id: string; employee_id: string | null; employee_name: string; number: string; kind: CustodyForm['kind'];
  status: CustodyForm['status']; origin: CustodyForm['origin']; issued_on: string; generated_path: string | null; signed_path: string | null;
  signed_on: string | null; needs_review: boolean; intake: IntakeSummary | null; notes: string; linked_form_id: string | null;
  superseded_by_form_id: string | null; from_company_id: string | null; source_file: string | null; from_import: boolean; imported: boolean; cancelled_number: string | null; created_at: string; updated_at: string;
}
export interface CustodyItemRow {
  custody_form_id: string; item_id: string; link_source: CustodyItem['linkSource']; condition: CustodyItem['condition'];
  line_status: CustodyItem['lineStatus']; chosen_condition: CustodyItem['chosenCondition']; released_on: string | null; released_by_form_id: string | null;
}
export interface MaintenanceRow {
  id: string; item_id: string; company_id: string; list: MaintenanceCase['list']; problem: string; entered_on: string; employee_id: string | null;
  employee_name: string; temporary_item_id: string | null; quotation_path: string | null; repair_place: string; cost: number | string | null;
  repair_approved: boolean; maintenance_company_id: string | null; returned_on: string | null; invoice_path: string | null; invoice_cost: number | string | null;
  paid_by: MaintenanceCase['paidBy']; closed_on: string | null; created_at: string;
}
export interface MaintenanceCompanyRow { id: string; name_en: string; name_ar: string; mobile: string; email: string }
export interface ItDocumentRow { kind: ItDocument['kind']; file_path: string; file_name: string; content_type: string; size_bytes: number; uploaded_at: string }
export interface ActivityRow {
  id: number; occurred_at: string; actor_id: string | null; actor_label: string; source: ActivityEntry['source']; action: string;
  entity_type: string; entity_id: string | null; entity_label: string; company_id: string | null; employee_id: string | null;
  changes: ActivityEntry['changes']; details: ActivityEntry['details']; batch_id: number | null;
}

export const toCompany = (r: CompanyRow): Company => ({
  id: r.id, name: r.name, code: r.code, color: r.color, sortOrder: r.sort_order, logoPath: r.logo_path, legalName: r.legal_name,
});
export const toCompanyDocument = (r: CompanyDocumentRow): CompanyDocument => ({
  companyId: r.company_id, kind: r.kind, filePath: r.file_path, fileName: r.file_name, contentType: r.content_type, sizeBytes: Number(r.size_bytes), uploadedAt: r.uploaded_at,
});
export const toProfile = (r: ProfileRow): Profile => ({
  userId: r.user_id, email: r.email, displayName: r.display_name, position: r.position, role: r.role, isOwner: r.is_owner, mustChangePassword: r.must_change_password, language: r.language === 'ar' ? 'ar' : 'en',
});
export const toEmployee = (r: EmployeeRow): Employee => ({
  id: r.id, companyId: r.company_id, name: r.name, employeeNumber: r.employee_number, email: r.email, phone: r.phone, nationalId: r.national_id,
  department: r.department, position: r.position, positionAr: r.position_ar, departmentNumber: r.department_number, job: r.job,
  managerName: r.manager_name, managerNumber: r.manager_number, status: r.status, joinedOn: r.joined_on, leftOn: r.left_on, hrInactive: r.hr_inactive, hrInactiveOn: r.hr_inactive_on,
  createdAt: r.created_at, updatedAt: r.updated_at,
});
export const toSupplier = (r: SupplierRow): Supplier => ({ id: r.id, name: r.name });
export const toItem = (r: ItemRow): Item => ({
  id: r.id, companyId: r.company_id, supplierId: r.supplier_id, kind: r.kind, category: r.category, name: r.name, brand: r.brand, model: r.model, serial: r.serial,
  specs: r.specs, condition: r.condition, rating: r.rating, color: r.color, status: r.status, source: r.source, notes: r.notes,
  createdAt: r.created_at, updatedAt: r.updated_at,
});
export const toAssignment = (r: AssignmentRow): Assignment => ({
  id: r.id, itemId: r.item_id, employeeId: r.employee_id, employeeName: r.employee_name, custodyFormId: r.custody_form_id, assignedOn: r.assigned_on, returnedOn: r.returned_on,
  conditionOut: r.condition_out, conditionIn: r.condition_in, returnReason: r.return_reason, createdAt: r.created_at,
});
export const toCustodyForm = (r: CustodyFormRow): CustodyForm => ({
  id: r.id, companyId: r.company_id, employeeId: r.employee_id, employeeName: r.employee_name, number: r.number, cancelledNumber: r.cancelled_number ?? null, kind: r.kind, status: r.status,
  origin: r.origin, issuedOn: r.issued_on, generatedPath: r.generated_path, signedPath: r.signed_path, signedOn: r.signed_on, needsReview: r.needs_review,
  intake: r.intake, notes: r.notes, linkedFormId: r.linked_form_id, supersededByFormId: r.superseded_by_form_id, fromCompanyId: r.from_company_id,
  sourceFile: r.source_file, fromImport: r.from_import, imported: r.imported,
  createdAt: r.created_at, updatedAt: r.updated_at,
});
export const toCustodyItem = (r: CustodyItemRow): CustodyItem => ({
  custodyFormId: r.custody_form_id, itemId: r.item_id, linkSource: r.link_source, condition: r.condition,
  lineStatus: r.line_status, chosenCondition: r.chosen_condition, releasedOn: r.released_on, releasedByFormId: r.released_by_form_id,
});
export const toMaintenanceCase = (r: MaintenanceRow): MaintenanceCase => ({
  id: r.id, itemId: r.item_id, companyId: r.company_id, list: r.list, problem: r.problem, enteredOn: r.entered_on, employeeId: r.employee_id,
  employeeName: r.employee_name, temporaryItemId: r.temporary_item_id, quotationPath: r.quotation_path, repairPlace: r.repair_place,
  cost: r.cost === null ? null : Number(r.cost), repairApproved: r.repair_approved, maintenanceCompanyId: r.maintenance_company_id, returnedOn: r.returned_on,
  invoicePath: r.invoice_path, invoiceCost: r.invoice_cost === null ? null : Number(r.invoice_cost), paidBy: r.paid_by, closedOn: r.closed_on, createdAt: r.created_at,
});
export const toMaintenanceCompany = (r: MaintenanceCompanyRow): MaintenanceCompany => ({ id: r.id, nameEn: r.name_en, nameAr: r.name_ar, mobile: r.mobile, email: r.email });
export const toItDocument = (r: ItDocumentRow): ItDocument => ({
  kind: r.kind, filePath: r.file_path, fileName: r.file_name, contentType: r.content_type, sizeBytes: Number(r.size_bytes), uploadedAt: r.uploaded_at,
});
export const toActivity = (r: ActivityRow): ActivityEntry => ({
  id: r.id, occurredAt: r.occurred_at, actorId: r.actor_id, actorLabel: r.actor_label, source: r.source, action: r.action, entityType: r.entity_type,
  entityId: r.entity_id, entityLabel: r.entity_label, companyId: r.company_id, employeeId: r.employee_id, changes: r.changes, details: r.details, batchId: r.batch_id,
});

export function companyColumns(patch: CompanyPatch): Partial<CompanyRow> {
  const out: Partial<CompanyRow> = {};
  if (patch.code !== undefined) out.code = patch.code.trim().toUpperCase();
  if (patch.color !== undefined) out.color = patch.color;
  if (patch.legalName !== undefined) out.legal_name = patch.legalName.trim();
  return out;
}

export function employeeColumns(input: Partial<EmployeeInput>): Partial<EmployeeRow> {
  const out: Partial<EmployeeRow> = {};
  if (input.name !== undefined) out.name = input.name.trim();
  if (input.employeeNumber !== undefined) out.employee_number = input.employeeNumber.trim();
  if (input.email !== undefined) out.email = input.email.trim();
  if (input.phone !== undefined) out.phone = input.phone.trim();
  if (input.nationalId !== undefined) out.national_id = input.nationalId.trim();
  if (input.department !== undefined) out.department = input.department.trim();
  if (input.position !== undefined) out.position = input.position.trim();
  if (input.positionAr !== undefined) out.position_ar = input.positionAr.trim();
  if (input.departmentNumber !== undefined) out.department_number = input.departmentNumber.trim();
  if (input.job !== undefined) out.job = input.job.trim();
  if (input.managerName !== undefined) out.manager_name = input.managerName.trim();
  if (input.managerNumber !== undefined) out.manager_number = input.managerNumber.trim();
  if (input.joinedOn !== undefined) out.joined_on = input.joinedOn || null;
  return out;
}

export function itemColumns(input: Partial<ItemInput>): Partial<ItemRow> {
  const out: Partial<ItemRow> = {};
  if (input.kind !== undefined) out.kind = input.kind;
  if (input.category !== undefined) out.category = input.category.trim();
  if (input.name !== undefined) out.name = input.name.trim();
  if (input.brand !== undefined) out.brand = input.brand.trim();
  if (input.model !== undefined) out.model = input.model.trim();
  if (input.serial !== undefined) out.serial = input.serial?.trim() || null;
  if (input.specs !== undefined) out.specs = input.specs.trim();
  if (input.condition !== undefined) out.condition = input.condition;
  if (input.rating !== undefined) out.rating = input.rating.trim();
  if (input.color !== undefined) out.color = input.color.trim();
  if (input.notes !== undefined) out.notes = input.notes.trim();
  if (input.supplierId !== undefined) out.supplier_id = input.supplierId;
  return out;
}
