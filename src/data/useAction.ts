import { useCallback, useState } from 'react';
import { useToast } from '@/ui/Toast';
import { errorMessage } from '@/lib/errors';
import { useInvalidateCompany } from './hooks';

interface RunOptions {
  success?: string;
  rethrow?: boolean;
}

export function useAction() {
  const invalidate = useInvalidateCompany();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  const run = useCallback(async <T,>(work: () => Promise<T>, options: RunOptions = {}): Promise<T | undefined> => {
    setBusy(true);
    try {
      const result = await work();
      await invalidate();
      if (options.success) toast.show(options.success);
      return result;
    } catch (err) {
      if (options.rethrow) throw err;
      toast.error(errorMessage(err));
      return undefined;
    } finally {
      setBusy(false);
    }
  }, [invalidate, toast]);

  return { run, busy };
}
