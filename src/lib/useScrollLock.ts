import { useEffect } from 'react';

let holders = 0;

export function useScrollLock(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const root = document.documentElement;
    if (holders++ === 0) root.style.overflow = 'hidden';
    return () => {
      if (--holders === 0) root.style.overflow = '';
    };
  }, [active]);
}
