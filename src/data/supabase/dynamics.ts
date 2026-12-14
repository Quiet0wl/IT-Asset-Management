import { FunctionsHttpError } from '@supabase/supabase-js';
import type { DynamicsApi } from '../source';
import type { SyncResult, SyncSkipped } from '../types';
import { supabase } from './client';

interface SkippedRow { name?: string; employee_number?: string; company?: string; reason?: string }
interface SyncReply { added?: number; updated?: number; marked?: number; cleared?: number; in_trash?: number; skipped?: SkippedRow[]; error?: string }

export const dynamics: DynamicsApi = {
  async sync(company): Promise<SyncResult> {
    const { data, error } = await supabase.functions.invoke<SyncReply>('dynamics-sync', { body: company ? { company } : {} });
    if (error) {
      const detail = error instanceof FunctionsHttpError ? await error.context.json().catch(() => null) as SyncReply | null : null;
      throw new Error(detail?.error || error.message);
    }
    const n = (v: number | undefined) => Number(v ?? 0) || 0;
    const skipped: SyncSkipped[] = (Array.isArray(data?.skipped) ? data.skipped : [])
      .map((row) => ({ name: row.name ?? '', employeeNumber: row.employee_number ?? '', company: row.company ?? '', reason: row.reason ?? '' }));
    return { added: n(data?.added), updated: n(data?.updated), marked: n(data?.marked), cleared: n(data?.cleared), inTrash: n(data?.in_trash), skipped };
  },
};
