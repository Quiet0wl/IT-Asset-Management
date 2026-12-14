export const ENTITIES = {
  employees: { set: 'Employees', fields: ['PersonnelNumber', 'Name', 'EmploymentLegalEntityId', 'PrimaryContactEmail', 'PrimaryContactPhone', 'EmploymentStartDate', 'EmploymentEndDate'] },
  assignments: { set: 'PositionWorkerAssignments', fields: ['PositionId', 'PersonnelNumber', 'IsPrimaryPosition', 'ValidFrom', 'ValidTo'] },
  positions: { set: 'PositionDetails', fields: ['PositionId', 'Description', 'DepartmentNumber', 'JobId', 'ValidFrom', 'ValidTo'] },
  hierarchies: { set: 'PositionHierarchies', fields: ['PositionId', 'ParentPositionId', 'HierarchyTypeName', 'ValidFrom', 'ValidTo'] },
  departments: { set: 'OperatingUnits', fields: ['OperatingUnitNumber', 'Name'] },
} as const;

type Value = string | number | boolean | null | undefined;
export interface DynamicsEmployee { PersonnelNumber?: Value; Name?: Value; EmploymentLegalEntityId?: Value; PrimaryContactEmail?: Value; PrimaryContactPhone?: Value; EmploymentStartDate?: Value; EmploymentEndDate?: Value }
export interface DynamicsAssignment { PositionId?: Value; PersonnelNumber?: Value; IsPrimaryPosition?: Value; ValidFrom?: Value; ValidTo?: Value }
export interface DynamicsPosition { PositionId?: Value; Description?: Value; DepartmentNumber?: Value; JobId?: Value; ValidFrom?: Value; ValidTo?: Value }
export interface DynamicsHierarchy { PositionId?: Value; ParentPositionId?: Value; HierarchyTypeName?: Value; ValidFrom?: Value; ValidTo?: Value }
export interface DynamicsDepartment { OperatingUnitNumber?: Value; Name?: Value }

export interface DynamicsData {
  employees: DynamicsEmployee[];
  assignments: DynamicsAssignment[];
  positions: DynamicsPosition[];
  hierarchies: DynamicsHierarchy[];
  departments: DynamicsDepartment[];
}

export interface SyncEmployee {
  company: string;
  employee_number: string;
  name: string;
  email: string;
  phone: string;
  position: string;
  department: string;
  department_number: string;
  job: string;
  manager_name: string;
  manager_number: string;
  joined_on: string | null;
}

export interface EndedEmployment { company: string; employee_number: string; ended_on: string; name: string }

export interface SkippedEmployee { name: string; employee_number: string; company: string; reason: string }

export const SKIP_REASON = {
  noNumber: 'It has no personnel number.',
  noName: 'It has no name.',
  noCompany: 'Its company is not one of the companies of the site.',
  leftOut: 'It is on the list of records the sync leaves out.',
  ended: 'Its employment has ended.',
  inTrash: 'It is in Recovery: deleted in the site.',
} as const;

export interface SyncInput {
  active: SyncEmployee[];
  ended: EndedEmployment[];
  skipped: SkippedEmployee[];
}

const COMPANIES: Record<string, string[]> = {
  Afaq: ['afaq', 'afq', 'آفاق', 'شركة آفاق للهندسة'],
  Lamsa: ['lamsa', 'lms', 'لمسة', 'شركة لمسة للتصميم'],
  Masar: ['masar', 'msr', 'مسار', 'شركة مسار للفعاليات'],
  Midad: ['midad', 'mdd', 'مداد', 'شركة مداد للإعلام'],
  Nawa: ['nawa', 'nwa', 'نواة', 'شركة نواة للإنتاج'],
  Nukhbawi: ['nukhbawi', 'nkhb', 'النخبوي', 'شركة النخبوي القابضة'],
  Rakeez: ['rakeez', 'rkz', 'ركيز', 'شركة ركيز لتقنية المعلومات'],
  Rasm: ['rasm', 'rsm', 'r brand', 'رسم', 'شركة رسم للعلامات التجارية'],
  Sanad: ['sanad', 'snd', 'سند', 'شركة سند للخدمات المخبرية'],
  Wahj: ['wahj', 'whj', 'وهج', 'شركة وهج للنقل'],
  Wasl: ['wasl', 'wsl', 'وصل', 'شركة وصل للخدمات اللوجستية'],
};
const SKIP_COMPANIES = ['cons', 'dat'];
const SKIP_PERSONNEL = ['9999'];

const key = (s: Value): string => String(s ?? '').toLowerCase()
  .replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/^شركه\s+/, '')
  .replace(/[\s_\-.:]+/g, ' ').trim();
const squash = (s: Value): string => key(s).replace(/ /g, '');
const text = (v: Value): string => {
  if (v === null || v === undefined) return '';
  const s = String(v).replace(/[​-‏‪-‮ ]/g, ' ').replace(/\s+/g, ' ').trim();
  return /^(n\/?a|na|-|none|null|0)$/i.test(s) ? '' : s;
};

export function companyOf(value: Value): string {
  const v = squash(value);
  if (!v) return '';
  for (const [name, aliases] of Object.entries(COMPANIES)) {
    if (aliases.some((a) => squash(a) === v)) return name;
  }
  for (const [name, aliases] of Object.entries(COMPANIES)) {
    if (aliases.some((a) => squash(a).length > 3 && v.includes(squash(a)))) return name;
  }
  return '';
}

export const cleanPersonnel = (v: Value): string => text(v).replace(/\.0+$/, '').replace(/\s/g, '').toUpperCase();

export const COMPANY_NAMES = Object.keys(COMPANIES);

export function forCompany(input: SyncInput, company: string): SyncInput {
  const own = <T extends { company: string }>(rows: T[]) => rows.filter((e) => e.company === company);
  return { active: own(input.active), ended: own(input.ended), skipped: own(input.skipped) };
}

const raw = (v: Value): string => (v === null || v === undefined ? '' : String(v));

const RIYADH_OFFSET_MS = 3 * 3_600_000;
export function dynamicsDate(v: Value): string | null {
  if (v === null || v === undefined || v === '') return null;
  const t = Date.parse(String(v));
  if (Number.isNaN(t)) return null;
  const day = new Date(t + RIYADH_OFFSET_MS).toISOString().slice(0, 10);
  return day >= '2154-01-01' || day < '1901-01-01' ? null : day;
}

const validOn = (r: { ValidFrom?: Value; ValidTo?: Value }, today: string): boolean => {
  const from = dynamicsDate(r.ValidFrom);
  const to = dynamicsDate(r.ValidTo);
  return (!from || from <= today) && (!to || to >= today);
};
const isYes = (v: Value): boolean => v === true || v === 'Yes' || v === 1;

export const riyadhToday = (now = Date.now()): string => new Date(now + RIYADH_OFFSET_MS).toISOString().slice(0, 10);

const FIELDS: Array<keyof SyncEmployee> = ['employee_number', 'name', 'company', 'email', 'phone', 'position', 'department_number', 'department', 'job', 'joined_on', 'manager_name'];
const filled = (e: SyncEmployee): number => FIELDS.filter((f) => text(e[f])).length;

export function buildSyncInput(data: DynamicsData, today: string): SyncInput {
  const positionOf = new Map<string, string>();
  for (const a of data.assignments.filter((x) => validOn(x, today)).sort((x, y) => Number(isYes(y.IsPrimaryPosition)) - Number(isYes(x.IsPrimaryPosition)))) {
    const number = cleanPersonnel(a.PersonnelNumber);
    if (number && !positionOf.has(number)) positionOf.set(number, raw(a.PositionId));
  }
  const holderOf = new Map<string, string>();
  for (const [number, position] of positionOf) if (!holderOf.has(position)) holderOf.set(position, number);
  const details = new Map(data.positions.filter((p) => validOn(p, today)).map((p) => [raw(p.PositionId), p]));
  const parentOf = new Map(data.hierarchies.filter((h) => validOn(h, today) && key(h.HierarchyTypeName) === 'line').map((h) => [raw(h.PositionId), raw(h.ParentPositionId)]));
  const departmentName = new Map(data.departments.map((d) => [raw(d.OperatingUnitNumber), raw(d.Name)]));
  const nameOf = new Map<string, string>();
  for (const e of data.employees) {
    const number = cleanPersonnel(e.PersonnelNumber);
    if (number && text(e.Name) && !nameOf.has(number)) nameOf.set(number, raw(e.Name));
  }

  const active = new Map<string, SyncEmployee>();
  const ended = new Map<string, EndedEmployment>();
  const skipped = new Map<string, SkippedEmployee>();
  for (const e of data.employees) {
    const number = cleanPersonnel(e.PersonnelNumber);
    if (!text(e.Name) && !number) continue;
    const companyColumn = companyOf(e.EmploymentLegalEntityId) || text(e.EmploymentLegalEntityId);
    const company = companyOf(companyColumn);
    const skip = (reason: string) => skipped.set(`${company || companyColumn}|${number || raw(e.Name)}`, { name: raw(e.Name), employee_number: number, company: company || companyColumn, reason });
    if (SKIP_PERSONNEL.includes(number) || SKIP_COMPANIES.includes(squash(companyColumn))) { skip(SKIP_REASON.leftOut); continue; }
    if (!company || !text(e.Name) || !number) { skip(!company ? SKIP_REASON.noCompany : !number ? SKIP_REASON.noNumber : SKIP_REASON.noName); continue; }
    const k = `${company}|${number}`;
    const endedOn = dynamicsDate(e.EmploymentEndDate);
    if (endedOn && endedOn < today) {
      const prev = ended.get(k);
      if (!prev || endedOn > prev.ended_on) ended.set(k, { company, employee_number: number, ended_on: endedOn, name: raw(e.Name) });
      continue;
    }
    const position = positionOf.get(number) ?? '';
    const detail = details.get(position);
    const departmentNumber = raw(detail?.DepartmentNumber);
    const manager = holderOf.get(parentOf.get(position) ?? '');
    const row: SyncEmployee = {
      company, employee_number: number, name: raw(e.Name), email: raw(e.PrimaryContactEmail), phone: raw(e.PrimaryContactPhone),
      position: raw(detail?.Description), department: departmentName.get(departmentNumber) ?? '', department_number: departmentNumber,
      job: raw(detail?.JobId), manager_name: manager ? nameOf.get(manager) ?? '' : '', manager_number: manager ?? '', joined_on: dynamicsDate(e.EmploymentStartDate),
    };
    const prev = active.get(k);
    if (!prev || filled(row) > filled(prev)) active.set(k, row);
  }
  for (const k of active.keys()) { ended.delete(k); skipped.delete(k); }
  return { active: [...active.values()], ended: [...ended.values()], skipped: [...skipped.values()] };
}
