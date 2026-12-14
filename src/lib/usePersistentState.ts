import { useCallback, useState, type SetStateAction } from 'react';

const PREFIX = 'nukhbawi:page:';

function read<T>(key: string, initial: T): T {
  try {
    const stored = sessionStorage.getItem(PREFIX + key);
    return stored === null ? initial : (JSON.parse(stored) as T);
  } catch {
    return initial;
  }
}

export function usePersistentState<T>(key: string | undefined, initial: T): [T, (next: SetStateAction<T>) => void] {
  const [value, setValue] = useState<T>(() => (key ? read(key, initial) : initial));
  const set = useCallback((next: SetStateAction<T>) => setValue((current) => {
    const resolved = typeof next === 'function' ? (next as (prev: T) => T)(current) : next;
    if (key) {
      try { sessionStorage.setItem(PREFIX + key, JSON.stringify(resolved)); } catch { }
    }
    return resolved;
  }), [key]);
  return [value, set];
}

export function forgetSessionState(): void {
  for (const storage of [sessionStorage, localStorage]) {
    try {
      for (const key of Object.keys(storage)) if (key.startsWith(PREFIX)) storage.removeItem(key);
    } catch { }
  }
}
