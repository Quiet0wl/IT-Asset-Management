import type { EmployeesApi } from '../source';
import { chunks, rowsOf, supabase, unwrap } from './client';
import { itemsSeen } from './items';
import { employeeColumns, toAssignment, toEmployee, toItem, type AssignmentRow, type EmployeeRow, type ItemRow } from './rows';

const employeesSeen = () => rowsOf('employees_seen');

async function readEmployee(id: string) {
  return toEmployee(unwrap(await employeesSeen().eq('id', id).single<EmployeeRow>()));
}

async function patch(id: string, columns: Partial<EmployeeRow>) {
  if (!unwrap(await supabase.from('employees').update(columns).eq('id', id).select('id').returns<Array<{ id: string }>>()).length) throw new Error('You cannot do this.');
  return readEmployee(id);
}

export const employees: EmployeesApi = {
  async list(companyId) {
    return unwrap(await employeesSeen().eq('company_id', companyId).order('name').returns<EmployeeRow[]>()).map(toEmployee);
  },
  async get(id) {
    const { data, error } = await employeesSeen().eq('id', id).maybeSingle<EmployeeRow>();
    if (error) throw new Error(error.message);
    return data ? toEmployee(data) : null;
  },
  async create(companyId, input) {
    const row = { company_id: companyId, ...employeeColumns(input) };
    return readEmployee(unwrap(await supabase.from('employees').insert(row).select('id').single<{ id: string }>()).id);
  },
  async createMany(companyId, inputs) {
    if (!inputs.length) return [];
    const rows = inputs.map((input) => ({ company_id: companyId, ...employeeColumns(input) }));
    const ids = unwrap(await supabase.from('employees').insert(rows).select('id').returns<Array<{ id: string }>>()).map((row) => row.id);
    const groups = await Promise.all(chunks(ids).map(async (group) => unwrap(await employeesSeen().in('id', group).returns<EmployeeRow[]>())));
    return groups.flat().map(toEmployee);
  },
  async update(id, input) {
    return patch(id, employeeColumns(input));
  },
  async deactivate(id, on) {
    return toEmployee(unwrap(await supabase.rpc('deactivate_employee', { p_employee_id: id, p_on: on })) as EmployeeRow);
  },
  async reactivate(id) {
    return patch(id, { status: 'active', left_on: null });
  },
  async remove(id) {
    const { error } = await supabase.rpc('admin_delete_employee', { p_employee_id: id });
    if (error) throw new Error(error.message);
  },
  async listInactiveFromHr() {
    const people = unwrap(await employeesSeen().eq('hr_inactive', true).order('name').returns<EmployeeRow[]>()).map(toEmployee);
    if (!people.length) return { employees: [], holdings: [] };
    const open = unwrap(await supabase.from('assignments').select('*').in('employee_id', people.map((e) => e.id)).is('returned_on', null).returns<AssignmentRow[]>()).map(toAssignment);
    const items = open.length ? unwrap(await itemsSeen().in('id', open.map((a) => a.itemId)).returns<ItemRow[]>()).map(toItem) : [];
    const byId = new Map(items.map((it) => [it.id, it]));
    const holdings = open.flatMap((a) => {
      const item = byId.get(a.itemId);
      return item && a.employeeId ? [{ employeeId: a.employeeId, item, since: a.assignedOn }] : [];
    });
    return { employees: people, holdings };
  },
  async approveInactive(id, on) {
    return toEmployee(unwrap(await supabase.rpc('hr_approve_inactive', { p_employee_id: id, p_on: on })) as EmployeeRow);
  },
  async keepActive(id) {
    return toEmployee(unwrap(await supabase.rpc('hr_keep_active', { p_employee_id: id })) as EmployeeRow);
  },
};
