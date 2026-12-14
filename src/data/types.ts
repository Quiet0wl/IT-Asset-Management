export type Role = 'admin' | 'viewer' | 'procurement_manager' | 'procurement';
export type ItemKind = 'device' | 'accessory';
export type ItemStatus = 'in_stock' | 'on_hold' | 'assigned' | 'pending_return' | 'maintenance' | 'damaged' | 'temporary' | 'retired';
export type Condition = 'new' | 'used';
export type AckCondition = 'new' | 'used';
export type ItemSource = 'manual' | 'import' | 'intake';
export type EmployeeStatus = 'active' | 'left';
export type CustodyStatus = 'draft' | 'generated' | 'signed' | 'void';
export type CustodyOrigin = 'generated' | 'uploaded';
export type DocumentKind = 'acknowledgement' | 'legacy' | 'return' | 'clearance';
export type AcknowledgementKind = Extract<DocumentKind, 'acknowledgement' | 'legacy'>;
export type LineStatus = 'waiting' | 'live' | 'released';
export type LinkSource = 'manual' | 'auto_serial' | 'auto_created' | 'possible_match';
export type ReturnReason = 'manual' | 'employee_left' | 'transfer' | 'cancelled' | 'clearance' | 'admin_delete' | 'damaged' | 'temporary_returned';
export type ActivitySource = 'user' | 'system';
export type ReturnDestination = 'stock' | 'previous';

export interface Session {
  userId: string;
  email: string;
}

export interface Profile {
  userId: string;
  email: string;
  displayName: string;
  position: string;
  role: Role;
  isOwner: boolean;
  mustChangePassword: boolean;
  language: Language;
}

export type Language = 'en' | 'ar';

export interface Company {
  id: string;
  name: string;
  code: string;
  color: string;
  sortOrder: number;
  logoPath: string | null;
  legalName: string;
}

export type CompanyDocumentKind = 'commercial_registration' | 'vat_certificate' | 'national_address';

export interface CompanyDocument {
  companyId: string;
  kind: CompanyDocumentKind;
  filePath: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  uploadedAt: string;
}

export interface CompanyPatch {
  code?: string;
  color?: string;
  legalName?: string;
}

export interface Employee {
  id: string;
  companyId: string;
  name: string;
  employeeNumber: string;
  email: string;
  phone: string;
  nationalId: string;
  department: string;
  position: string;
  positionAr: string;
  departmentNumber: string;
  job: string;
  managerName: string;
  managerNumber: string;
  status: EmployeeStatus;
  joinedOn: string | null;
  leftOn: string | null;
  hrInactive: boolean;
  hrInactiveOn: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SyncResult {
  added: number;
  updated: number;
  marked: number;
  cleared: number;
  inTrash: number;
  skipped: SyncSkipped[];
}

export interface SyncSkipped {
  name: string;
  employeeNumber: string;
  company: string;
  reason: string;
}

export interface HrInactiveList {
  employees: Employee[];
  holdings: Array<{ employeeId: string; item: Item; since: string }>;
}

export interface EmployeeInput {
  name: string;
  employeeNumber: string;
  email: string;
  phone: string;
  nationalId: string;
  department: string;
  position: string;
  positionAr?: string;
  departmentNumber?: string;
  job?: string;
  managerName: string;
  managerNumber?: string;
  joinedOn: string | null;
}

export interface Supplier {
  id: string;
  name: string;
}

export interface Item {
  id: string;
  companyId: string | null;
  supplierId: string | null;
  kind: ItemKind;
  category: string;
  name: string;
  brand: string;
  model: string;
  serial: string | null;
  specs: string;
  condition: Condition;
  rating: string;
  color: string;
  status: ItemStatus;
  source: ItemSource;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface ItemInput {
  kind: ItemKind;
  category: string;
  name: string;
  brand: string;
  model: string;
  serial: string | null;
  specs: string;
  condition: Condition;
  rating: string;
  color: string;
  notes: string;
  supplierId?: string | null;
}

export type MaintenanceList = 'repairable' | 'damaged';
export type MaintenancePayer = 'company' | 'employee';

export interface MaintenanceCompany {
  id: string;
  nameEn: string;
  nameAr: string;
  mobile: string;
  email: string;
}

export interface MaintenanceCompanyInput {
  nameEn: string;
  nameAr: string;
  mobile: string;
  email: string;
}

export type ItDocumentKind = 'it_policy' | 'it_sla';

export interface ItDocument {
  kind: ItDocumentKind;
  filePath: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  uploadedAt: string;
}

export interface MaintenanceCase {
  id: string;
  itemId: string;
  companyId: string;
  list: MaintenanceList;
  problem: string;
  enteredOn: string;
  employeeId: string | null;
  employeeName: string;
  temporaryItemId: string | null;
  quotationPath: string | null;
  repairPlace: string;
  cost: number | null;
  repairApproved: boolean;
  maintenanceCompanyId: string | null;
  returnedOn: string | null;
  invoicePath: string | null;
  invoiceCost: number | null;
  paidBy: MaintenancePayer | null;
  closedOn: string | null;
  createdAt: string;
}

export interface Assignment {
  id: string;
  itemId: string;
  employeeId: string | null;
  employeeName: string;
  custodyFormId: string | null;
  assignedOn: string;
  returnedOn: string | null;
  conditionOut: Condition;
  conditionIn: Condition | null;
  returnReason: ReturnReason | null;
  createdAt: string;
}

export interface IntakeSummary {
  fileName: string;
  fileType: string;
  method: 'text' | 'ocr' | 'docx' | 'failed';
  serialsFound: string[];
  fields: Record<string, string>;
  textLength: number;
  error?: string;
}

export interface CustodyForm {
  id: string;
  companyId: string;
  employeeId: string | null;
  employeeName: string;
  number: string;
  cancelledNumber: string | null;
  kind: DocumentKind;
  status: CustodyStatus;
  origin: CustodyOrigin;
  issuedOn: string;
  generatedPath: string | null;
  signedPath: string | null;
  signedOn: string | null;
  needsReview: boolean;
  intake: IntakeSummary | null;
  notes: string;
  linkedFormId: string | null;
  supersededByFormId: string | null;
  fromCompanyId: string | null;
  sourceFile: string | null;
  fromImport: boolean;
  imported: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CustodyItem {
  custodyFormId: string;
  itemId: string;
  linkSource: LinkSource;
  condition: AckCondition;
  lineStatus: LineStatus;
  chosenCondition: Condition | null;
  releasedOn: string | null;
  releasedByFormId: string | null;
}

export interface IntakeLine {
  action: 'link' | 'create' | 'skip';
  itemId?: string;
  linkSource?: LinkSource;
  newItem?: ItemInput;
}

export interface IntakeCommit {
  employeeId: string;
  issuedOn: string;
  signed: boolean;
  file: File;
  lines: IntakeLine[];
  intake: IntakeSummary;
  needsReview: boolean;
  notes: string;
}

export interface ImportEmployee {
  companyId: string;
  input: EmployeeInput;
}

export interface ImportEmployeesResult {
  created: number;
  updated: number;
  unchanged: number;
}

export interface ImportItem {
  input: ItemInput;
  ackCondition: AckCondition;
  ordinal: number;
}

export interface ImportDocument {
  companyId: string;
  employeeNumber: string;
  issuedOn: string;
  signed: boolean;
  sourceFile: string | null;
  file: Blob | null;
  items: ImportItem[];
}

export interface ImportDocumentResult {
  formId: string;
  number: string;
  formCreated: boolean;
  itemsCreated: number;
  itemsLinked: number;
  itemsExisting: number;
  skipped: Array<{ item: string; reason: string }>;
}

export interface ImportAssignedItem {
  companyId: string;
  employeeNumber: string;
  assignedOn: string;
  input: ItemInput;
  ordinal: number;
}

export interface ImportAssignedResult {
  created: boolean;
  reason: string | null;
}

export interface ImportStockItem {
  companyId: string | null;
  supplier: string | null;
  input: ItemInput;
  ordinal: number;
}

export interface ActivityEntry {
  id: number;
  occurredAt: string;
  actorId: string | null;
  actorLabel: string;
  source: ActivitySource;
  action: string;
  entityType: string;
  entityId: string | null;
  entityLabel: string;
  companyId: string | null;
  employeeId: string | null;
  changes: Record<string, { from: unknown; to: unknown }> | null;
  details: Record<string, unknown> | null;
  batchId: number | null;
}

export interface ActivityFilter {
  companyId: string | null;
  search: string;
  source: ActivitySource | '';
  action: string;
  entityType: string;
  entityId: string;
  employeeId: string;
  actorId: string;
  from: string;
  to: string;
  batchId?: number | null;
}

export interface ActivityPage {
  entries: ActivityEntry[];
  hasMore: boolean;
}

export interface ManagedUser {
  id: string;
  email: string;
  displayName: string;
  position: string;
  role: Role | null;
  isOwner: boolean;
  createdAt: string;
  lastSignInAt: string | null;
}

export interface NewUserInput {
  email: string;
  password: string;
  displayName: string;
  position: string;
  role: Role;
}

export interface UserPatch {
  displayName?: string;
  position?: string;
  role?: Role;
}

export type TrashKind = 'employee' | 'item' | 'supplier' | 'user' | 'document' | 'company_document';

export interface TrashEntry {
  kind: TrashKind;
  id: string;
  label: string;
  detail: string;
  companyId: string | null;
  deletedAt: string;
}
