import type { TrashApi } from '../source';
import type { TrashEntry } from '../types';
import { callAdminUsers } from './admin-users';
import { ensure, supabase, unwrap } from './client';

interface PurgeReply { removed: number; files?: Array<{ bucket: string; path: string }> }

interface TrashRow { kind: TrashEntry['kind']; id: string; label: string; detail: string; company_id: string | null; deleted_at: string }

export const trash: TrashApi = {
  async list() {
    const rows = unwrap(await supabase.rpc('trash_list')) as TrashRow[];
    return rows.map((r) => ({ kind: r.kind, id: r.id, label: r.label, detail: r.detail, companyId: r.company_id, deletedAt: r.deleted_at }));
  },
  async restore(kind, id) {
    ensure(await supabase.rpc('trash_restore', { p_kind: kind, p_id: id }));
  },
  async purge() {
    const reply = unwrap(await supabase.rpc('trash_purge')) as PurgeReply;
    const byBucket = new Map<string, string[]>();
    for (const file of reply.files ?? []) byBucket.set(file.bucket, [...(byBucket.get(file.bucket) ?? []), file.path]);
    await Promise.all([...byBucket].map(([bucket, paths]) => supabase.storage.from(bucket).remove(paths).catch(() => undefined)));
    await callAdminUsers({ action: 'purge_deleted' });
  },
};
