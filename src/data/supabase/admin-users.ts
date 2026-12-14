import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from './client';

export async function callAdminUsers<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke<T>('admin-users', { body });
  if (error) {
    if (error instanceof FunctionsHttpError) {
      const detail = await error.context.json().catch(() => null) as { error?: string } | null;
      throw new Error(detail?.error || error.message);
    }
    throw new Error(error.message);
  }
  return data as T;
}
