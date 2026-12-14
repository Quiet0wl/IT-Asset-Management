import { useState } from 'react';

export function useFormError(problem: string | null) {
  const [checked, setChecked] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  return {
    error: (checked ? problem : null) ?? failure,
    check: (): boolean => {
      setChecked(true);
      setFailure(null);
      return problem === null;
    },
    fail: setFailure,
  };
}
