import { createClient } from 'npm:@supabase/supabase-js@2.118.0';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const ROLES = ['admin', 'viewer', 'procurement_manager', 'procurement'] as const;
type Role = (typeof ROLES)[number];

interface RequestBody {
  action?: 'list' | 'create' | 'update' | 'reset_password' | 'purge_deleted' | 'change_password';
  email?: string;
  password?: string;
  displayName?: string;
  position?: string;
  role?: string;
  userId?: string;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

const isRole = (value: unknown): value is Role => typeof value === 'string' && (ROLES as readonly string[]).includes(value);

function secretKey(): string {
  const keys = Deno.env.get('SUPABASE_SECRET_KEYS');
  if (keys) return JSON.parse(keys)['default'];
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
}

const CLIENT_OPTIONS = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(Deno.env.get('SUPABASE_URL') ?? '', secretKey(), CLIENT_OPTIONS);

const MIN_PASSWORD = 8;
const TRASH_DAYS = 30;

async function isCurrentPassword(email: string, password: string): Promise<boolean> {
  const probe = createClient(Deno.env.get('SUPABASE_URL') ?? '', secretKey(), CLIENT_OPTIONS);
  const { data } = await probe.auth.signInWithPassword({ email, password });
  if (!data.session) return false;
  await probe.auth.signOut({ scope: 'local' });
  return true;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) return json({ error: 'Not signed in' }, 401);
  const { data: userData, error: userError } = await admin.auth.getUser(token);
  if (userError || !userData?.user) return json({ error: 'Not signed in' }, 401);
  const caller = userData.user;

  let body: RequestBody;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Invalid request body' }, 400);
  }

  const { data: callerProfile } = await admin.from('profiles').select('role, is_owner, must_change_password, deleted_at').eq('user_id', caller.id).maybeSingle();
  if (!callerProfile || callerProfile.deleted_at) return json({ error: 'No access' }, 403);

  if (body.action === 'change_password') {
    const password = body.password ?? '';
    if (!callerProfile.must_change_password) return json({ error: 'Your password does not need to be changed here' }, 400);
    if (password.length < MIN_PASSWORD) return json({ error: `The password must be at least ${MIN_PASSWORD} characters` }, 400);
    try {
      if (await isCurrentPassword(caller.email ?? '', password)) return json({ error: 'The new password must be different from the default one' }, 400);
      const { error } = await admin.auth.admin.updateUserById(caller.id, { password });
      if (error) throw error;
      const { error: flagError } = await admin.from('profiles').update({ must_change_password: false }).eq('user_id', caller.id);
      if (flagError) throw flagError;
      return json({ ok: true });
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : String(err) }, 400);
    }
  }

  if (!callerProfile.role || callerProfile.must_change_password) return json({ error: 'You cannot do this.' }, 403);

  const levelOf = async (key: string): Promise<string> => {
    if (callerProfile.is_owner) return 'edit';
    const { data, error } = await admin.from('role_permissions').select('level').eq('role', callerProfile.role).eq('key', key).maybeSingle();
    if (error) throw error;
    return data?.level ?? 'hidden';
  };
  const callerIsIt = callerProfile.role === 'admin';
  const touchesIt = async (userId: string | undefined, role: unknown): Promise<boolean> => {
    if (role === 'admin') return true;
    if (!userId) return false;
    const { data } = await admin.from('profiles').select('role').eq('user_id', userId).maybeSingle();
    return data?.role === 'admin';
  };

  const isOwnerAccount = async (userId: string | undefined): Promise<boolean> => {
    if (!userId) return false;
    const { data, error } = await admin.from('profiles').select('is_owner').eq('user_id', userId).maybeSingle();
    if (error) throw error;
    return data?.is_owner === true;
  };

  try {
    const needed = body.action === 'list' ? ['settings.users', ['view', 'edit']] as const
      : body.action === 'purge_deleted' ? ['settings.recovery', ['edit']] as const
        : ['settings.users', ['edit']] as const;
    if (!(needed[1] as readonly string[]).includes(await levelOf(needed[0]))) return json({ error: 'You cannot do this.' }, 403);
    if ((body.action === 'create' || body.action === 'update' || body.action === 'reset_password') && !callerIsIt && await touchesIt(body.userId, body.role)) {
      return json({ error: 'You cannot do this.' }, 403);
    }
    if ((body.action === 'update' || body.action === 'reset_password') && !callerProfile.is_owner && await isOwnerAccount(body.userId)) {
      return json({ error: 'You cannot do this.' }, 403);
    }

    switch (body.action) {
      case 'list': {
        const { data, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
        if (error) throw error;
        const { data: profiles, error: profileError } = await admin.from('profiles').select('user_id, role, display_name, position, is_owner, deleted_at');
        if (profileError) throw profileError;
        const byId = new Map(profiles.map((p) => [p.user_id, p]));
        const users = data.users
          .filter((u) => !byId.get(u.id)?.deleted_at)
          .map((u) => ({
            id: u.id,
            email: u.email ?? '',
            displayName: byId.get(u.id)?.display_name ?? '',
            position: byId.get(u.id)?.position ?? '',
            role: byId.get(u.id)?.role ?? null,
            isOwner: byId.get(u.id)?.is_owner ?? false,
            createdAt: u.created_at,
            lastSignInAt: u.last_sign_in_at ?? null,
          }));
        return json({ users });
      }

      case 'create': {
        const email = (body.email ?? '').trim();
        const password = body.password ?? '';
        const displayName = (body.displayName ?? '').trim();
        const position = (body.position ?? '').trim();
        if (!email || !password) return json({ error: 'Email and password are required' }, 400);
        if (!displayName) return json({ error: 'The name is required' }, 400);
        if (password.length < MIN_PASSWORD) return json({ error: `Password must be at least ${MIN_PASSWORD} characters` }, 400);
        if (!isRole(body.role)) return json({ error: 'Invalid role' }, 400);
        const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
        if (error) throw error;
        const { error: profileError } = await admin
          .from('profiles')
          .insert({ user_id: data.user.id, email, display_name: displayName, position, role: body.role, must_change_password: true });
        if (profileError) {
          await admin.auth.admin.deleteUser(data.user.id);
          throw profileError;
        }
        return json({ id: data.user.id });
      }

      case 'update': {
        if (!body.userId) return json({ error: 'Invalid request' }, 400);
        const columns: Record<string, string> = {};
        if (body.displayName !== undefined) {
          if (!body.displayName.trim()) return json({ error: 'The name is required' }, 400);
          columns.display_name = body.displayName.trim();
        }
        if (body.position !== undefined) columns.position = body.position.trim();
        if (body.role !== undefined) {
          if (!isRole(body.role)) return json({ error: 'Invalid role' }, 400);
          const { data: current } = await admin.from('profiles').select('role').eq('user_id', body.userId).maybeSingle();
          if (current?.role !== body.role) {
            if (body.userId === caller.id) return json({ error: 'You cannot change your own role' }, 400);
            columns.role = body.role;
          }
        }
        const { data: target, error: targetError } = await admin.auth.admin.getUserById(body.userId);
        if (targetError || !target?.user) return json({ error: 'User not found' }, 404);
        const { data: existing } = await admin.from('profiles').select('user_id').eq('user_id', body.userId).maybeSingle();
        if (existing) {
          if (!Object.keys(columns).length) return json({ ok: true });
          const { error } = await admin.from('profiles').update(columns).eq('user_id', body.userId);
          if (error) throw error;
        } else {
          if (!columns.role) return json({ error: 'Choose a role for this account' }, 400);
          const { error } = await admin.from('profiles').insert({ user_id: body.userId, email: target.user.email ?? '', ...columns });
          if (error) throw error;
        }
        return json({ ok: true });
      }

      case 'reset_password': {
        const password = body.password ?? '';
        if (!body.userId) return json({ error: 'Invalid request' }, 400);
        if (password.length < MIN_PASSWORD) return json({ error: `Password must be at least ${MIN_PASSWORD} characters` }, 400);
        const { data: target } = await admin.from('profiles').select('user_id').eq('user_id', body.userId).is('deleted_at', null).maybeSingle();
        if (!target) return json({ error: 'User not found' }, 404);
        const { error } = await admin.auth.admin.updateUserById(body.userId, { password });
        if (error) throw error;
        const { error: flagError } = await admin.from('profiles').update({ must_change_password: true }).eq('user_id', body.userId);
        if (flagError) throw flagError;
        return json({ ok: true });
      }

      case 'purge_deleted': {
        const limit = new Date(Date.now() - TRASH_DAYS * 86_400_000).toISOString();
        const { data: expired, error } = await admin.from('profiles').select('user_id').lte('deleted_at', limit);
        if (error) throw error;
        for (const row of expired) {
          const { error: deleteError } = await admin.auth.admin.deleteUser(row.user_id);
          if (deleteError) throw deleteError;
        }
        return json({ removed: expired.length });
      }

      default:
        return json({ error: 'Unknown action' }, 400);
    }
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
});
