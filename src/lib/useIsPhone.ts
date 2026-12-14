import { useCallback, useSyncExternalStore } from 'react';

export const PHONE_QUERY = '(max-width: 760px)';

export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback((onChange: () => void) => {
    const media = window.matchMedia(query);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, [query]);
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, () => false);
}

export function useIsPhone(): boolean {
  return useMediaQuery(PHONE_QUERY);
}
