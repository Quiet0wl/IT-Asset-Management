import { createContext, Fragment, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useDataSource } from '@/data/DataSourceContext';
import { keys } from '@/data/keys';
import type { Language, Profile } from '@/data/types';
import { applyLanguage, getLanguage } from '@/i18n/language';
import { errorMessage } from '@/lib/errors';
import { useToast } from '@/ui/Toast';
import { useSession } from './SessionProvider';

const STORAGE_KEY = 'nukhbawi:language';

interface LanguageApi { language: Language; setLanguage: (language: Language) => void }
const LanguageContext = createContext<LanguageApi | null>(null);

function readStored(): Language {
  try { return localStorage.getItem(STORAGE_KEY) === 'ar' ? 'ar' : 'en'; } catch { return 'en'; }
}
function store(language: Language): void {
  try { localStorage.setItem(STORAGE_KEY, language); } catch { }
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const { session, profile } = useSession();
  const source = useDataSource();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [onDevice, setOnDevice] = useState<Language>(readStored);
  const language = profile ? profile.language : onDevice;

  if (getLanguage() !== language) {
    applyLanguage(language);
    store(language);
  }

  const setLanguage = useCallback((next: Language) => {
    setOnDevice(next);
    store(next);
    if (!profile || !session) return;
    const key = [...keys.profile, session.userId];
    const setOnProfile = (value: Language) => queryClient.setQueryData<Profile | null>(key, (p) => (p ? { ...p, language: value } : p));
    const before = profile.language;
    setOnProfile(next);
    source.auth.setLanguage(next).catch((err: unknown) => {
      setOnProfile(before);
      setOnDevice(before);
      store(before);
      toast.error(errorMessage(err));
    });
  }, [profile, session, queryClient, source, toast]);

  const api = useMemo(() => ({ language, setLanguage }), [language, setLanguage]);
  return <LanguageContext.Provider value={api}>{children}</LanguageContext.Provider>;
}

export function useLanguage(): LanguageApi {
  const api = useContext(LanguageContext);
  if (!api) throw new Error('useLanguage must be used inside LanguageProvider');
  return api;
}

export function InLanguage({ children }: { children: ReactNode }) {
  return <Fragment key={useLanguage().language}>{children}</Fragment>;
}
