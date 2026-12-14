import type {
  CompanyDocument,
  ActivityEntry, ActivitySource, Assignment, Company, CustodyForm, CustodyItem, DocumentKind, Employee, Item, ItemStatus, ItDocument, LineStatus,
  MaintenanceCase, MaintenanceCompany, ManagedUser, Profile, ReturnReason, Role, Supplier, TrashEntry,
} from '@/data/types';
import { EVERYTHING, NOTHING, STARTING_PERMISSIONS, type PermissionKey, type PermissionRole, type Permissions } from '@/lib/permissions';
import { CURRENT_FORM_FROM, isAcknowledgementKind, NEW_KEPT_DAYS, UNPAID_STOCK } from '@/lib/derive';
import { itemLabel } from '@/lib/format';
import type { DynamicsData } from '../../supabase/functions/dynamics-sync/employees.ts';

export interface MemorySeed {
  companies: Company[];
  employees: Employee[];
  items: Item[];
  assignments: Assignment[];
  custodyForms: CustodyForm[];
  custodyItems: CustodyItem[];
  activity: ActivityEntry[];
  users: ManagedUser[];
  suppliers?: Supplier[];
  maintenance?: MaintenanceCase[];
  files?: Map<string, Blob>;
  dynamics?: DynamicsData;
  oldNumbers?: Record<string, string>;
  maintenanceCompanies?: MaintenanceCompany[];
}

export const startingPermissions = (): Record<PermissionRole, Permissions> =>
  structuredClone(STARTING_PERMISSIONS);

export interface LogInput {
  action: string;
  entityType: string;
  entityId: string | null;
  entityLabel: string;
  companyId: string | null;
  employeeId?: string | null;
  source?: ActivitySource;
  changes?: ActivityEntry['changes'];
  details?: ActivityEntry['details'];
}

export type TrashRecord = TrashEntry & { record: Employee | Item | Supplier | ManagedUser | CustodyForm | CompanyDocument };

export const uid = (): string => crypto.randomUUID();
export const nowIso = (): string => new Date().toISOString();

const SKIP_DIFF = new Set(['updatedAt', 'createdAt', 'intake', 'generatedPath', 'signedPath', 'logoPath', 'employeeName']);

export function diff<T extends object>(before: T, after: T): ActivityEntry['changes'] {
  const out: NonNullable<ActivityEntry['changes']> = {};
  for (const key of Object.keys(after) as Array<keyof T & string>) {
    if (SKIP_DIFF.has(key)) continue;
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) out[key] = { from: before[key], to: after[key] };
  }
  return out;
}

const SERIES: Record<DocumentKind, string> = { acknowledgement: '', legacy: 'LG-', return: 'RT-', clearance: 'CL-' };

export class MemoryStore {
  companies: Company[];
  employees: Employee[];
  items: Item[];
  assignments: Assignment[];
  custodyForms: CustodyForm[];
  custodyItems: CustodyItem[];
  activity: ActivityEntry[];
  users: ManagedUser[];
  suppliers: Supplier[];
  maintenance: MaintenanceCase[];
  files: Map<string, Blob>;
  trash: TrashRecord[] = [];
  batch: number | null = null;
  dynamics: DynamicsData | null;
  hrKept = new Set<string>();
  companyDocuments: CompanyDocument[] = [];
  itNotes = new Map<string, string>();
  oldNumbers: Map<string, string>;
  rolePermissions = startingPermissions();
  maintenanceCompanies: MaintenanceCompany[];
  itDocuments: ItDocument[] = [];
  profile: Profile | null = null;
  languages = readLanguages();
  private nextActivityId: number;

  constructor(seed: MemorySeed) {
    this.companies = [...seed.companies];
    this.employees = [...seed.employees];
    this.items = [...seed.items];
    this.assignments = [...seed.assignments];
    this.custodyForms = [...seed.custodyForms];
    this.custodyItems = [...seed.custodyItems];
    this.activity = [...seed.activity];
    this.users = [...seed.users];
    this.suppliers = [...(seed.suppliers ?? [])];
    this.maintenance = [...(seed.maintenance ?? [])];
    this.files = seed.files ?? new Map();
    this.dynamics = seed.dynamics ?? null;
    this.oldNumbers = new Map(Object.entries(seed.oldNumbers ?? {}));
    this.maintenanceCompanies = [...(seed.maintenanceCompanies ?? [])];
    this.nextActivityId = Math.max(0, ...this.activity.map((a) => a.id)) + 1;
  }

  signIn(email: string, role: Role, displayName: string, position: string, isOwner: boolean): Profile {
    const language = this.languages.get(email.toLowerCase()) ?? 'en';
    this.profile = { userId: `user-${email}`, email, displayName, position, role, isOwner, mustChangePassword: false, language };
    return this.profile;
  }

  requireAdmin(): void {
    if (this.profile?.role !== 'admin') throw new Error('You do not have permission to do that.');
  }

  role(): Role | null {
    return this.profile?.role ?? null;
  }

  levels(): Permissions {
    const role = this.role();
    if (!role) return NOTHING;
    return this.profile?.isOwner ? EVERYTHING : this.rolePermissions[role];
  }

  sees(...keys: PermissionKey[]): boolean {
    const levels = this.levels();
    return keys.some((key) => levels[key] !== 'hidden');
  }

  edits(...keys: PermissionKey[]): boolean {
    const levels = this.levels();
    return keys.some((key) => levels[key] === 'edit');
  }

  requireEdit(...keys: PermissionKey[]): void {
    if (!this.edits(...keys)) throw new Error('You cannot do this.');
  }

  seenEmployee(employee: Employee): Employee {
    const basic = this.sees('employee.basic') ? {} : { employeeNumber: '', position: '', positionAr: '', job: '', department: '', departmentNumber: '', managerName: '', managerNumber: '' };
    return {
      ...employee,
      ...basic,
      nationalId: this.sees('employee.national_id') ? employee.nationalId : '',
      phone: this.sees('employee.contact') ? employee.phone : '',
      email: this.sees('employee.contact') ? employee.email : '',
    };
  }

  seenItem(item: Item): Item {
    const details = this.sees('item.details') ? {} : { category: '', brand: '', model: '', serial: null, specs: '', rating: '', color: '' };
    return { ...item, ...details, notes: this.sees('item.notes') ? item.notes : '' };
  }

  log(input: LogInput): number {
    const id = this.nextActivityId++;
    this.activity.unshift({
      id,
      occurredAt: nowIso(),
      actorId: this.profile?.userId ?? null,
      actorLabel: this.profile?.displayName || this.profile?.email || '',
      source: input.source ?? 'user',
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      entityLabel: input.entityLabel,
      companyId: input.companyId,
      employeeId: input.employeeId ?? null,
      changes: input.changes && Object.keys(input.changes).length ? input.changes : null,
      details: input.details ?? null,
      batchId: this.batch,
    });
    return id;
  }

  company(id: string): Company {
    const c = this.companies.find((x) => x.id === id);
    if (!c) throw new Error('Company not found');
    return c;
  }

  employee(id: string): Employee {
    const e = this.employees.find((x) => x.id === id);
    if (!e) throw new Error('Employee not found');
    return e;
  }

  supplier(id: string): Supplier {
    const s = this.suppliers.find((x) => x.id === id);
    if (!s) throw new Error('Supplier not found');
    return s;
  }

  item(id: string): Item {
    const it = this.items.find((x) => x.id === id);
    if (!it) throw new Error('Item not found');
    return it;
  }

  form(id: string): CustodyForm {
    const f = this.custodyForms.find((x) => x.id === id);
    if (!f) throw new Error('Document not found');
    return f;
  }

  openAssignment(itemId: string): Assignment | undefined {
    return this.assignments.find((a) => a.itemId === itemId && a.returnedOn === null);
  }

  liveAckLine(itemId: string): CustodyItem | undefined {
    return this.custodyItems.find((l) => l.itemId === itemId && l.lineStatus === 'live' && isAcknowledgementKind(this.form(l.custodyFormId).kind));
  }

  linesOf(formId: string): CustodyItem[] {
    return this.custodyItems.filter((l) => l.custodyFormId === formId);
  }

  replaceCompany(updated: Company): Company {
    this.companies = this.companies.map((c) => (c.id === updated.id ? updated : c));
    return updated;
  }

  replaceItem(updated: Item): Item {
    this.items = this.items.map((it) => (it.id === updated.id ? updated : it));
    return updated;
  }

  replaceEmployee(updated: Employee): Employee {
    this.employees = this.employees.map((e) => (e.id === updated.id ? updated : e));
    return updated;
  }

  replaceForm(updated: CustodyForm): CustodyForm {
    this.custodyForms = this.custodyForms.map((f) => (f.id === updated.id ? updated : f));
    return updated;
  }

  nextDocumentNumber(companyId: string, kind: DocumentKind, issuedOn: string): string {
    if (issuedOn < CURRENT_FORM_FROM) return 'N/A';
    const year = issuedOn.slice(0, 4);
    const prefix = `${this.company(companyId).code}-${SERIES[kind]}${year}-`;
    const all = [...this.custodyForms, ...this.trash.filter((t) => t.kind === 'document').map((t) => t.record as CustodyForm)]
      .filter((f) => f.companyId === companyId && f.kind === kind);
    const used = new Set(all.filter((f) => f.number.startsWith(prefix)).map((f) => Number(f.number.slice(prefix.length)) || 0));
    const freed = all.flatMap((f) => (f.cancelledNumber?.startsWith(prefix) ? [Number(f.cancelledNumber.slice(prefix.length)) || 0] : [])).filter((n) => n > 0 && !used.has(n));
    const next = freed.length ? Math.min(...freed) : Math.max(0, ...used) + 1;
    return `${prefix}${String(next).padStart(4, '0')}`;
  }

  setItemState(itemId: string, status: ItemStatus, employee: { id: string | null; name: string } | null, document: string | null, admin = false): void {
    const it = this.item(itemId);
    if (it.status === status) return;
    this.replaceItem({ ...it, status, updatedAt: nowIso() });
    this.log({
      action: 'state_changed', entityType: 'item', entityId: it.id, entityLabel: itemLabel(it), companyId: it.companyId, employeeId: employee?.id ?? null,
      changes: { status: { from: it.status, to: status } },
      details: { employee: employee?.name ?? '', document, admin_delete: admin },
    });
  }

  logCompanyMove(
    itemId: string, employee: { id: string | null; name: string } | null, document: string | null, fromCompanyId: string | null, toCompanyId: string | null,
    reason: 'company_transfer' | 'acknowledgement' | 'back_to_unpaid_stock' = 'company_transfer',
  ): void {
    const it = this.item(itemId);
    const name = (companyId: string | null) => (companyId ? this.company(companyId).name : UNPAID_STOCK);
    this.log({
      action: 'company_moved', entityType: 'item', entityId: it.id, entityLabel: itemLabel(it), companyId: toCompanyId ?? fromCompanyId, employeeId: employee?.id ?? null,
      details: { employee: employee?.name ?? '', document, reason, from_company: name(fromCompanyId), to_company: name(toCompanyId) },
    });
  }

  settleCondition(itemId: string, on: string): void {
    const it = this.item(itemId);
    const open = this.openAssignment(itemId);
    if (it.condition !== 'new' || !open || (it.status !== 'assigned' && it.status !== 'pending_return')) return;
    const days = Math.round((Date.parse(on) - Date.parse(open.assignedOn)) / 86_400_000);
    if (days > NEW_KEPT_DAYS) this.replaceItem({ ...it, condition: 'used', updatedAt: nowIso() });
  }

  openAssignmentFor(itemId: string, employee: Employee, on: string, formId: string | null): void {
    const it = this.item(itemId);
    this.assignments.unshift({
      id: uid(), itemId, employeeId: employee.id, employeeName: employee.name, custodyFormId: formId, assignedOn: on, returnedOn: null,
      conditionOut: it.condition, conditionIn: null, returnReason: null, createdAt: nowIso(),
    });
  }

  closeAssignment(itemId: string, on: string, reason: ReturnReason): void {
    const open = this.openAssignment(itemId);
    if (!open) return;
    const closed: Assignment = { ...open, returnedOn: on, conditionIn: this.item(itemId).condition, returnReason: reason };
    this.assignments = this.assignments.map((a) => (a.id === open.id ? closed : a));
  }

  setLine(formId: string, itemId: string, patch: Partial<Pick<CustodyItem, 'lineStatus' | 'releasedOn' | 'releasedByFormId'>>): void {
    this.custodyItems = this.custodyItems.map((l) => (l.custodyFormId === formId && l.itemId === itemId ? { ...l, ...patch } : l));
  }

  releaseLines(formId: string, on: string, byFormId: string | null, only?: LineStatus[]): void {
    this.custodyItems = this.custodyItems.map((l) => (
      l.custodyFormId === formId && l.lineStatus !== 'released' && (!only || only.includes(l.lineStatus))
        ? { ...l, lineStatus: 'released', releasedOn: on, releasedByFormId: byFormId } : l));
  }

  releaseAckLine(itemId: string, on: string, byFormId: string | null): CustodyItem | undefined {
    const line = this.liveAckLine(itemId);
    if (line) this.setLine(line.custodyFormId, itemId, { lineStatus: 'released', releasedOn: on, releasedByFormId: byFormId });
    return line;
  }
}

const LANGUAGES_KEY = 'nukhbawi:prototype-languages';

function readLanguages(): Map<string, Profile['language']> {
  try {
    const saved = JSON.parse(localStorage.getItem(LANGUAGES_KEY) ?? '{}') as Record<string, string>;
    return new Map(Object.entries(saved).map(([email, language]) => [email, language === 'ar' ? 'ar' : 'en']));
  } catch { return new Map(); }
}

export function saveLanguages(languages: Map<string, Profile['language']>): void {
  try { localStorage.setItem(LANGUAGES_KEY, JSON.stringify(Object.fromEntries(languages))); } catch { }
}
