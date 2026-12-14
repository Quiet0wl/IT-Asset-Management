import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useDataSource } from '@/data/DataSourceContext';
import { keys } from '@/data/keys';
import type { Profile, Role, Session } from '@/data/types';
import type { Access } from '@/lib/access';
import { NOTHING, type PermissionKey, type Permissions } from '@/lib/permissions';
import { forgetSessionState } from '@/lib/usePersistentState';

interface SessionApi {
  session: Session | null | undefined;
  profile: Profile | null | undefined;
  profileError: string | null;
  isAdmin: boolean;
  role: Role | null;
  levels: Permissions;
  canSee: (...keys: PermissionKey[]) => boolean;
  canEdit: (...keys: PermissionKey[]) => boolean;
  access: Access;
  levelsReady: boolean;
  levelsError: string | null;
  retryLevels: () => void;
  isOwner: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const SessionContext = createContext<SessionApi | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const source = useDataSource();
  const queryClient = useQueryClient();
  const [session, setSession] = useState<Session | null | undefined>(undefined);

  useEffect(() => {
    let active = true;
    source.auth.getSession().then((s) => { if (active) setSession(s); }).catch(() => { if (active) setSession(null); });
    const unsubscribe = source.auth.onChange((s) => { if (active) setSession(s); });
    return () => { active = false; unsubscribe(); };
  }, [source]);

  const profileQuery = useQuery({
    queryKey: [...keys.profile, session?.userId ?? ''],
    queryFn: () => source.auth.getProfile(),
    enabled: Boolean(session),
    staleTime: 5 * 60 * 1000,
  });

  const permissionsQuery = useQuery({
    queryKey: [...keys.myPermissions, session?.userId ?? '', profileQuery.data?.mustChangePassword ?? true],
    queryFn: () => source.permissions.mine(),
    enabled: Boolean(session) && Boolean(profileQuery.data) && !profileQuery.data?.mustChangePassword,
    staleTime: 5 * 60 * 1000,
  });

  const signIn = useCallback(async (email: string, password: string) => {
    queryClient.clear();
    await source.auth.signIn(email, password);
  }, [source, queryClient]);

  const signOut = useCallback(async () => {
    await source.auth.signOut();
    queryClient.clear();
    forgetSessionState();
    setSession(null);
  }, [source, queryClient]);

  const isOwner = Boolean(profileQuery.data?.isOwner);
  const levels = permissionsQuery.data ?? NOTHING;
  const isAdmin = profileQuery.data?.role === 'admin' && !profileQuery.data.mustChangePassword;
  const api = useMemo<SessionApi>(() => ({
    session,
    profile: session ? (profileQuery.isPending ? undefined : profileQuery.data ?? null) : null,
    profileError: profileQuery.error ? (profileQuery.error as Error).message : null,
    isAdmin,
    role: profileQuery.data?.role ?? null,
    levels,
    canSee: (...wanted) => wanted.some((key) => levels[key] !== 'hidden'),
    canEdit: (...wanted) => wanted.some((key) => levels[key] === 'edit'),
    access: { levels, isIt: isAdmin },
    levelsReady: permissionsQuery.isSuccess,
    levelsError: permissionsQuery.error ? (permissionsQuery.error as Error).message : null,
    retryLevels: () => void permissionsQuery.refetch(),
    isOwner,
    signIn,
    signOut,
  }), [session, profileQuery.isPending, profileQuery.data, profileQuery.error, isOwner, isAdmin, levels, permissionsQuery.isSuccess, permissionsQuery.error, permissionsQuery.refetch, signIn, signOut]);

  return <SessionContext.Provider value={api}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionApi {
  const api = useContext(SessionContext);
  if (!api) throw new Error('useSession must be used inside SessionProvider');
  return api;
}
