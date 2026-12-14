import type { Employee, SyncResult, SyncSkipped } from '@/data/types';
import { buildSyncInput, COMPANY_NAMES, forCompany, riyadhToday, SKIP_REASON, type DynamicsData, type SyncEmployee } from '../../supabase/functions/dynamics-sync/employees.ts';
import { MemoryStore, diff, nowIso, uid } from './store';

const fieldsOf = (row: SyncEmployee): Partial<Employee> => ({
  name: row.name, email: row.email, phone: row.phone, position: row.position, department: row.department,
  departmentNumber: row.department_number, job: row.job, managerName: row.manager_name, managerNumber: row.manager_number, joinedOn: row.joined_on,
});

export function syncFromDynamics(store: MemoryStore, data: DynamicsData | null, company: string | null = null): SyncResult {
  store.requireAdmin();
  if (company && !COMPANY_NAMES.includes(company)) throw new Error(`${company} is not one of the 11 companies.`);
  const everything = data ? buildSyncInput(data, riyadhToday()) : { active: [], ended: [], skipped: [] };
  const input = company ? forCompany(everything, company) : everything;
  if (!input.active.length) {
    const reason = `${company ? `Sync of ${company}: ` : ''}Dynamics returned no employee of ${company ?? 'the 11 companies'}, so nothing was changed.`;
    store.log({ action: 'sync_failed', entityType: 'sync', entityId: null, entityLabel: '', companyId: null, details: { reason } });
    throw new Error(reason);
  }

  const companyId = (name: string) => store.companies.find((c) => c.name.toLowerCase() === name.toLowerCase())?.id ?? null;
  const rows = input.active.flatMap((row) => { const id = companyId(row.company); return id ? [{ ...row, companyId: id }] : []; });
  const seen = new Set(rows.map((r) => `${r.companyId}|${r.employee_number}`));
  const endedOn = new Map(input.ended.map((e) => [`${companyId(e.company)}|${e.employee_number}`, e.ended_on]));
  const logEmployee = (action: string, e: Employee, extra: { changes?: ReturnType<typeof diff>; details?: Record<string, unknown> } = {}) =>
    store.log({ action, entityType: 'employee', entityId: e.id, entityLabel: e.name, companyId: e.companyId, employeeId: e.id, ...extra });

  const entry = store.log({ action: 'synced', entityType: 'sync', entityId: null, entityLabel: '', companyId: null, details: {} });
  store.batch = entry;
  let inTrash = 0;
  const skipped: SyncSkipped[] = input.skipped.map((row) => ({ name: row.name, employeeNumber: row.employee_number, company: row.company, reason: row.reason }));
  try {
    for (const row of rows) {
      const emp = store.employees.find((e) => e.companyId === row.companyId && e.employeeNumber === row.employee_number);
      if (!emp) {
        if (store.trash.some((t) => t.kind === 'employee' && t.companyId === row.companyId && (t.record as Employee).employeeNumber === row.employee_number)) {
          inTrash++;
          skipped.push({ name: row.name, employeeNumber: row.employee_number, company: row.company, reason: SKIP_REASON.inTrash });
          continue;
        }
        const created: Employee = {
          id: uid(), companyId: row.companyId, employeeNumber: row.employee_number, name: row.name, email: row.email, phone: row.phone, nationalId: '',
          position: row.position, positionAr: '', department: row.department, departmentNumber: row.department_number, job: row.job, managerName: row.manager_name, managerNumber: row.manager_number,
          status: 'active', joinedOn: row.joined_on, leftOn: null, hrInactive: false, hrInactiveOn: null, createdAt: nowIso(), updatedAt: nowIso(),
        };
        store.employees.push(created);
        logEmployee('created', created);
        continue;
      }
      const after = { ...emp, ...fieldsOf(row) };
      const changes = diff(emp, after);
      if (changes && Object.keys(changes).length) logEmployee('updated', store.replaceEmployee({ ...after, updatedAt: nowIso() }), { changes });
      const current = store.employee(emp.id);
      if (current.hrInactive) logEmployee('hr_mark_cleared', store.replaceEmployee({ ...current, hrInactive: false, hrInactiveOn: null }));
      store.hrKept.delete(emp.id);
    }
    const companies = new Set(rows.map((r) => r.companyId));
    for (const emp of [...store.employees]) {
      const k = `${emp.companyId}|${emp.employeeNumber}`;
      if (emp.status !== 'active' || !emp.employeeNumber || emp.hrInactive || store.hrKept.has(emp.id) || !companies.has(emp.companyId) || seen.has(k)) continue;
      const on = endedOn.get(k) ?? null;
      logEmployee('hr_marked_inactive', store.replaceEmployee({ ...emp, hrInactive: true, hrInactiveOn: on }), on ? { details: { ended_on: on } } : {});
    }
    for (const row of input.ended) {
      const id = companyId(row.company);
      const known = (e: Employee) => e.companyId === id && e.employeeNumber === row.employee_number;
      if (id && !store.employees.some(known) && !store.trash.some((t) => t.kind === 'employee' && known(t.record as Employee))) {
        skipped.push({ name: row.name, employeeNumber: row.employee_number, company: row.company, reason: SKIP_REASON.ended });
      }
    }
  } finally {
    store.batch = null;
  }

  const lines = store.activity.filter((e) => e.batchId === entry);
  const count = (action: string) => lines.filter((e) => e.action === action).length;
  const result: SyncResult = { added: count('created'), updated: count('updated'), marked: count('hr_marked_inactive'), cleared: count('hr_mark_cleared'), inTrash, skipped };
  const details = { added: result.added, updated: result.updated, marked: result.marked, cleared: result.cleared, in_trash: inTrash, read: rows.length, company };
  store.activity = store.activity.map((e) => (e.id === entry ? { ...e, occurredAt: nowIso(), details } : e));
  store.activity.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt) || b.id - a.id);
  return result;
}
