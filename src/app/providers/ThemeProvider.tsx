import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

export type Theme = 'dark' | 'light';
const STORAGE_KEY = 'nukhbawi:theme';
const DEVICE_LIGHT = '(prefers-color-scheme: light)';

interface ThemeApi { theme: Theme; toggle: () => void }
const ThemeContext = createContext<ThemeApi | null>(null);

function readChoice(): Theme | null {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === 'dark' || stored === 'light') return stored;
  } catch { }
  return null;
}

const deviceTheme = (): Theme => (window.matchMedia(DEVICE_LIGHT).matches ? 'light' : 'dark');

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [choice, setChoice] = useState<Theme | null>(readChoice);
  const [device, setDevice] = useState<Theme>(deviceTheme);
  const theme = choice ?? device;

  useEffect(() => {
    const media = window.matchMedia(DEVICE_LIGHT);
    const follow = () => setDevice(media.matches ? 'light' : 'dark');
    media.addEventListener('change', follow);
    return () => media.removeEventListener('change', follow);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const toggle = useCallback(() => {
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    setChoice(next);
    try { localStorage.setItem(STORAGE_KEY, next); } catch { }
  }, [theme]);

  const api = useMemo(() => ({ theme, toggle }), [theme, toggle]);
  return <ThemeContext.Provider value={api}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeApi {
  const api = useContext(ThemeContext);
  if (!api) throw new Error('useTheme must be used inside ThemeProvider');
  return api;
}
