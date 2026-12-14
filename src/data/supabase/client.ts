import { createClient } from '@supabase/supabase-js';
import { AppError } from '@/lib/errors';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

if (!url || !key) {
  throw new AppError('Supabase is not configured. Copy .env.example to .env and fill in VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY.');
}

export const supabase = createClient(url, key, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
});

type TableRead = ReturnType<ReturnType<typeof supabase.from>['select']>;
export const rowsOf = (fn: string): TableRead => supabase.rpc(fn).select('*') as unknown as TableRead;

export function unwrap<T>(result: { data: T | null; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message);
  if (result.data === null) throw new Error('No data returned');
  return result.data;
}

export function ensure(result: { error: { message: string } | null }): void {
  if (result.error) throw new Error(result.error.message);
}

export function chunks<T>(values: T[], size = 100): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < values.length; i += size) out.push(values.slice(i, i + size));
  return out;
}
