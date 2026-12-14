import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useDataSource } from '@/data/DataSourceContext';
import { keys } from '@/data/keys';
import type { Company } from '@/data/types';
import { useSession } from './SessionProvider';

const STORAGE_KEY = 'nukhbawi:company';
const ALL_KEY = 'nukhbawi:company-all';

interface CompanyApi {
  companies: Company[];
  company: Company | null | undefined;
  all: boolean;
  error: string | null;
  setCompanyId: (id: string) => void;
  showAll: () => void;
  followCompany: (id: string) => void;
  openRecord: OpenRecord | null;
  setOpenRecord: (record: OpenRecord | null) => void;
  refetch: () => void;
}

export interface OpenRecord {
  kind: 'employee' | 'item';
  companyId: string | null;
}

const CompanyContext = createContext<CompanyApi | null>(null);

const stored = (key: string): string | null => { try { return localStorage.getItem(key); } catch { return null; } };
const store = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { } };

export function CompanyProvider({ children }: { children: ReactNode }) {
  const source = useDataSource();
  const { profile } = useSession();
  const [companyId, setCompanyIdState] = useState<string | null>(() => stored(STORAGE_KEY));
  const [all, setAll] = useState(() => stored(ALL_KEY) === 'on');
  const [openRecord, setOpenRecord] = useState<OpenRecord | null>(null);

  const query = useQuery({
    queryKey: keys.companies,
    queryFn: () => source.companies.list(),
    enabled: Boolean(profile),
    staleTime: 10 * 60 * 1000,
  });

  const companies = useMemo(() => query.data ?? [], [query.data]);
  const company = useMemo<Company | null | undefined>(() => {
    if (query.isPending && !query.data) return undefined;
    return companies.find((c) => c.id === companyId) ?? companies[0] ?? null;
  }, [companies, companyId, query.isPending, query.data]);

  const followCompany = useCallback((id: string) => {
    setCompanyIdState(id);
    store(STORAGE_KEY, id);
  }, []);
  const choose = useCallback((everyCompany: boolean) => {
    setAll(everyCompany);
    store(ALL_KEY, everyCompany ? 'on' : 'off');
  }, []);
  const setCompanyId = useCallback((id: string) => { followCompany(id); choose(false); }, [followCompany, choose]);
  const showAll = useCallback(() => choose(true), [choose]);

  const api = useMemo<CompanyApi>(() => ({
    companies,
    company,
    all,
    error: query.error ? (query.error as Error).message : null,
    setCompanyId,
    showAll,
    followCompany,
    openRecord,
    setOpenRecord,
    refetch: () => { void query.refetch(); },
  }), [companies, company, all, query, setCompanyId, showAll, followCompany, openRecord]);

  return <CompanyContext.Provider value={api}>{children}</CompanyContext.Provider>;
}

export function useCompany(): CompanyApi {
  const api = useContext(CompanyContext);
  if (!api) throw new Error('useCompany must be used inside CompanyProvider');
  return api;
}

export function useActiveCompany(): Company {
  const { company } = useCompany();
  if (!company) throw new Error('No active company');
  return company;
}

export function useScope(): { all: boolean; company: Company; companies: Company[]; name: string } {
  const { all, companies } = useCompany();
  const company = useActiveCompany();
  return { all, company, companies, name: all ? 'All companies' : company.name };
}

export function useOpenRecord(kind: OpenRecord['kind'], companyId: string | null | undefined): void {
  const { setOpenRecord } = useCompany();
  useEffect(() => {
    if (companyId === undefined) return undefined;
    setOpenRecord({ kind, companyId });
    return () => setOpenRecord(null);
  }, [kind, companyId, setOpenRecord]);
}
