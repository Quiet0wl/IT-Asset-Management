import type {
  AckCondition, ActivityFilter, ActivityPage, Assignment, Company, CompanyDocument, CompanyDocumentKind, CompanyPatch, CustodyForm, CustodyItem,
  Employee, EmployeeInput, HrInactiveList, ImportAssignedItem, ImportAssignedResult, ImportDocument, ImportDocumentResult, ImportEmployee, ImportEmployeesResult, ImportStockItem, IntakeCommit,
  Condition, Item, ItemInput, ItemKind, ItemSource, ItDocument, ItDocumentKind, Language, MaintenanceCase, MaintenanceCompany, MaintenanceCompanyInput, MaintenanceList, MaintenancePayer,
  ManagedUser, NewUserInput, Profile, ReturnDestination, Role, Session, Supplier, SyncResult, TrashEntry, TrashKind, UserPatch,
} from './types';
import type { Level, PermissionKey, PermissionRole, Permissions } from '@/lib/permissions';

export interface AuthApi {
  getSession(): Promise<Session | null>;
  onChange(callback: (session: Session | null) => void): () => void;
  signIn(email: string, password: string): Promise<void>;
  signOut(): Promise<void>;
  getProfile(): Promise<Profile | null>;
  changeDefaultPassword(newPassword: string): Promise<void>;
  setLanguage(language: Language): Promise<void>;
  // Demo only: opens the app as a role, or switches to it when already signed in.
  setDemoRole?(role: DemoRole): Promise<void>;
}

// 'owner' is the IT admin who owns the site and sees everything.
export type DemoRole = Role | 'owner';

export interface CompaniesApi {
  list(): Promise<Company[]>;
  update(id: string, patch: CompanyPatch): Promise<Company>;
  uploadLogo(id: string, file: File): Promise<Company>;
  removeLogo(id: string): Promise<Company>;
  logoFile(company: Company): Promise<Blob | null>;
}

export interface EmployeesApi {
  list(companyId: string): Promise<Employee[]>;
  get(id: string): Promise<Employee | null>;
  create(companyId: string, input: EmployeeInput): Promise<Employee>;
  createMany(companyId: string, inputs: EmployeeInput[]): Promise<Employee[]>;
  update(id: string, patch: Partial<EmployeeInput>): Promise<Employee>;
  deactivate(id: string, on: string): Promise<Employee>;
  reactivate(id: string): Promise<Employee>;
  remove(id: string): Promise<void>;
  listInactiveFromHr(): Promise<HrInactiveList>;
  approveInactive(id: string, on: string): Promise<Employee>;
  keepActive(id: string): Promise<Employee>;
}

export interface ItNotesApi {
  list(): Promise<Record<string, string>>;
  set(itemId: string, notes: string): Promise<void>;
}

export interface CompanyDocumentsApi {
  list(): Promise<CompanyDocument[]>;
  upload(companyId: string, kind: CompanyDocumentKind, file: File): Promise<CompanyDocument>;
  remove(companyId: string, kind: CompanyDocumentKind): Promise<void>;
  fileUrl(document: CompanyDocument): Promise<string>;
  download(document: CompanyDocument): Promise<Blob>;
}

export interface ItDocumentsApi {
  list(): Promise<ItDocument[]>;
  upload(kind: ItDocumentKind, file: File): Promise<ItDocument>;
  fileUrl(document: ItDocument): Promise<string>;
  download(document: ItDocument): Promise<Blob>;
}

export interface PermissionsApi {
  mine(): Promise<Permissions>;
  list(): Promise<Partial<Record<PermissionRole, Permissions>>>;
  set(role: PermissionRole, key: PermissionKey, level: Level): Promise<void>;
}

export interface MaintenanceCompaniesApi {
  list(): Promise<MaintenanceCompany[]>;
  create(input: MaintenanceCompanyInput): Promise<MaintenanceCompany>;
  update(id: string, input: MaintenanceCompanyInput): Promise<MaintenanceCompany>;
}

export interface DynamicsApi {
  sync(company?: string): Promise<SyncResult>;
}

export interface ItemsApi {
  list(companyId: string): Promise<Item[]>;
  listWithoutCompany(): Promise<Item[]>;
  listUnpaid(): Promise<Item[]>;
  listIncoming(companyId: string): Promise<Item[]>;
  get(id: string): Promise<Item | null>;
  listByIds(ids: string[]): Promise<Item[]>;
  findBySerialKeys(keys: string[]): Promise<Item[]>;
  create(companyId: string | null, input: ItemInput, source?: ItemSource): Promise<Item>;
  createMany(companyId: string, inputs: ItemInput[], source?: ItemSource): Promise<Item[]>;
  update(id: string, patch: Partial<ItemInput>): Promise<Item>;
  setKind(id: string, kind: ItemKind): Promise<Item>;
  setCompany(id: string, companyId: string): Promise<Item>;
  returnToUnpaidStock(id: string): Promise<Item>;
  setRetired(id: string, retired: boolean): Promise<Item>;
  remove(id: string): Promise<void>;
}

export interface AssignmentsApi {
  list(companyId: string): Promise<Assignment[]>;
  listForItems(itemIds: string[]): Promise<Assignment[]>;
  listForEmployee(employeeId: string): Promise<Assignment[]>;
}

export interface SuppliersApi {
  list(): Promise<Supplier[]>;
  create(name: string): Promise<Supplier>;
  rename(id: string, name: string): Promise<Supplier>;
  remove(id: string): Promise<void>;
}

export interface EnterMaintenanceInput {
  itemId: string;
  problem: string;
  maintenanceCompanyId: string;
  temporaryItemId: string | null;
}

export interface QuotationInput {
  file: File;
  cost: number;
}

export interface InvoiceInput {
  file: File;
  cost: number;
  paidBy: MaintenancePayer;
}

export interface MaintenanceApi {
  list(companyId: string): Promise<MaintenanceCase[]>;
  listInvoiced(): Promise<MaintenanceCase[]>;
  listForItem(itemId: string): Promise<MaintenanceCase[]>;
  enter(input: EnterMaintenanceInput): Promise<MaintenanceCase>;
  saveQuotation(caseId: string, input: QuotationInput): Promise<MaintenanceCase>;
  approveRepair(caseId: string): Promise<MaintenanceCase>;
  moveTo(caseId: string, list: MaintenanceList): Promise<MaintenanceCase>;
  markCameBack(caseId: string): Promise<MaintenanceCase>;
  saveInvoice(caseId: string, input: InvoiceInput): Promise<MaintenanceCase>;
  backToStock(caseId: string): Promise<MaintenanceCase>;
  returnTemporary(itemId: string): Promise<Item>;
}

export interface CustodyLineInput {
  itemId: string;
  condition: AckCondition;
}

export interface CreateCustodyInput {
  employeeId: string;
  items: CustodyLineInput[];
  issuedOn: string;
  notes: string;
}

export interface CreateReturnInput {
  employeeId: string;
  itemIds: string[];
  issuedOn: string;
  notes: string;
  conditions?: Record<string, Condition>;
}

export interface CreateClearanceInput {
  employeeId: string;
  issuedOn: string;
  notes: string;
}

export interface CreateTransferInput {
  itemIds: string[];
  toEmployeeId: string;
  issuedOn: string;
  notes: string;
}

export interface TakeBackLine {
  itemId: string;
  condition: Condition;
}

export interface CreateCompanyTransferInput {
  employeeId: string;
  toCompanyId: string;
  issuedOn: string;
  notes: string;
}

export interface CustodyApi {
  list(companyId: string): Promise<CustodyForm[]>;
  listForEmployee(employeeId: string): Promise<CustodyForm[]>;
  get(id: string): Promise<CustodyForm | null>;
  listItems(companyId: string): Promise<CustodyItem[]>;
  itemsOf(formId: string): Promise<Item[]>;
  create(input: CreateCustodyInput): Promise<CustodyForm>;
  createReturn(input: CreateReturnInput): Promise<CustodyForm>;
  createClearance(input: CreateClearanceInput): Promise<CustodyForm>;
  createTransfer(input: CreateTransferInput): Promise<CustodyForm>;
  takeBack(items: TakeBackLine[], on: string): Promise<void>;
  createCompanyTransfer(input: CreateCompanyTransferInput): Promise<CustodyForm>;
  saveGenerated(id: string, file: Blob): Promise<CustodyForm>;
  uploadSigned(id: string, file: File, signedOn: string): Promise<CustodyForm>;
  intake(input: IntakeCommit): Promise<CustodyForm>;
  cancel(id: string, destinations?: Record<string, ReturnDestination>): Promise<CustodyForm>;
  replaceSigned(id: string, file: File): Promise<CustodyForm>;
  removeSigned(id: string): Promise<CustodyForm>;
  remove(id: string, destinations?: Record<string, ReturnDestination>): Promise<void>;
  oldNumbers(): Promise<Record<string, string>>;
  resolveReview(id: string): Promise<CustodyForm>;
  update(id: string, patch: { notes?: string; issuedOn?: string }): Promise<CustodyForm>;
  fileUrl(path: string): Promise<string>;
  download(path: string): Promise<Blob>;
}

export interface ImportApi {
  employees(rows: ImportEmployee[]): Promise<ImportEmployeesResult>;
  legacyDocument(document: ImportDocument): Promise<ImportDocumentResult>;
  assignedItem(item: ImportAssignedItem): Promise<ImportAssignedResult>;
  stockItem(item: ImportStockItem): Promise<{ created: boolean }>;
  begin(): Promise<number>;
  finish(batch: number): Promise<void>;
  sampleFiles?(): Promise<{ workbook: File; archive: File }>;
}

export interface ActivityApi {
  list(filter: ActivityFilter, page: { limit: number; before?: string }): Promise<ActivityPage>;
}

export interface UsersApi {
  list(): Promise<ManagedUser[]>;
  create(input: NewUserInput): Promise<void>;
  update(userId: string, patch: UserPatch): Promise<void>;
  resetPassword(userId: string, password: string): Promise<void>;
  remove(userId: string): Promise<void>;
}

export interface TrashApi {
  list(): Promise<TrashEntry[]>;
  restore(kind: TrashKind, id: string): Promise<void>;
  purge(): Promise<void>;
}

export interface DataSource {
  readonly mode: 'supabase' | 'prototype';
  readonly auth: AuthApi;
  readonly companies: CompaniesApi;
  readonly employees: EmployeesApi;
  readonly items: ItemsApi;
  readonly assignments: AssignmentsApi;
  readonly suppliers: SuppliersApi;
  readonly custody: CustodyApi;
  readonly maintenance: MaintenanceApi;
  readonly imports: ImportApi;
  readonly activity: ActivityApi;
  readonly users: UsersApi;
  readonly trash: TrashApi;
  readonly dynamics: DynamicsApi;
  readonly companyDocuments: CompanyDocumentsApi;
  readonly itDocuments: ItDocumentsApi;
  readonly itNotes: ItNotesApi;
  readonly permissions: PermissionsApi;
  readonly maintenanceCompanies: MaintenanceCompaniesApi;
}
