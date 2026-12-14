import type { ActivityApi } from '../source';
import { supabase, unwrap } from './client';
import { toActivity, type ActivityRow } from './rows';

const cleanSearch = (s: string) => s.replace(/[,()%\\"']/g, ' ').trim();

const SEARCHED_DETAILS = ['employee', 'document', 'item', 'custody_number', 'from_company', 'to_company'];

const ALL_COMPANIES = ['imported', 'synced', 'sync_failed'];

export const activity: ActivityApi = {
  async list(filter, page) {
    let q = supabase.from('activity_log').select('*').order('occurred_at', { ascending: false }).order('id', { ascending: false }).limit(page.limit + 1);
    if (filter.batchId) q = q.eq('batch_id', filter.batchId);
    else if (!filter.entityId && !filter.employeeId) q = q.is('batch_id', null);
    if (filter.companyId) q = filter.batchId ? q.eq('company_id', filter.companyId) : q.or(`company_id.eq.${filter.companyId},action.in.(${ALL_COMPANIES.join(',')})`);
    if (filter.source) q = q.eq('source', filter.source);
    if (filter.action) q = q.eq('action', filter.action);
    if (filter.entityType) q = q.eq('entity_type', filter.entityType);
    if (filter.entityId) q = q.eq('entity_id', filter.entityId);
    if (filter.employeeId) q = q.eq('employee_id', filter.employeeId);
    if (filter.actorId) q = q.eq('actor_id', filter.actorId);
    if (filter.from) q = q.gte('occurred_at', `${filter.from}T00:00:00`);
    if (filter.to) q = q.lte('occurred_at', `${filter.to}T23:59:59.999`);
    if (page.before) q = q.lt('occurred_at', page.before);
    const search = cleanSearch(filter.search);
    if (search) q = q.or(['entity_label', 'actor_label', 'action', ...SEARCHED_DETAILS.map((key) => `details->>${key}`)].map((column) => `${column}.ilike.%${search}%`).join(','));
    const rows = unwrap(await q.returns<ActivityRow[]>());
    return { entries: rows.slice(0, page.limit).map(toActivity), hasMore: rows.length > page.limit };
  },
};
