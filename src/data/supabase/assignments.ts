import type { AssignmentsApi } from '../source';
import { supabase, unwrap } from './client';
import { openElsewhere } from './items';
import { toAssignment, type AssignmentRow } from './rows';

export const assignments: AssignmentsApi = {
  async list(companyId) {
    const own = supabase
      .from('assignments')
      .select('*, items!inner(company_id)')
      .eq('items.company_id', companyId)
      .order('assigned_on', { ascending: false })
      .returns<Array<AssignmentRow & { items: unknown }>>();
    const [mine, incoming] = await Promise.all([own, openElsewhere<AssignmentRow & { items: { company_id: string | null } }>(companyId, '*, items!inner(company_id)')]);
    return [...incoming, ...unwrap(mine)].map(toAssignment);
  },
  async listForItems(itemIds) {
    if (!itemIds.length) return [];
    return unwrap(await supabase.from('assignments').select('*').in('item_id', itemIds).order('assigned_on', { ascending: false }).returns<AssignmentRow[]>()).map(toAssignment);
  },
  async listForEmployee(employeeId) {
    return unwrap(await supabase.from('assignments').select('*').eq('employee_id', employeeId).order('assigned_on', { ascending: false }).returns<AssignmentRow[]>()).map(toAssignment);
  },
};
