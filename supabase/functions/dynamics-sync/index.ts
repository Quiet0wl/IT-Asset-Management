import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { buildSyncInput, COMPANY_NAMES, ENTITIES, forCompany, riyadhToday, type DynamicsData } from './employees.ts';

declare const EdgeRuntime: { waitUntil(task: Promise<unknown>): void };

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

function secretKey(): string {
  const keys = Deno.env.get('SUPABASE_SECRET_KEYS');
  if (keys) return JSON.parse(keys)['default'];
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
}

const admin = createClient(Deno.env.get('SUPABASE_URL') ?? '', secretKey(), { auth: { persistSession: false, autoRefreshToken: false } });

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err));

function setting(name: string): string {
  const value = (Deno.env.get(name) ?? '').trim();
  if (!value) throw new Error(`The Edge Function secret ${name} is not set.`);
  return value;
}

const ATTEMPTS = 4;
const WAIT_SECONDS = [2, 5, 10];
const MAX_REASON = 4000;

const pause = (seconds: number) => new Promise((resolve) => setTimeout(resolve, seconds * 1000));
const clip = (text: string) => (text.length > MAX_REASON ? `${text.slice(0, MAX_REASON)}…` : text);

function errorDetails(value: unknown, path = ''): string[] {
  if (typeof value === 'string') return value.trim() ? [path ? `${path}: ${value.trim()}` : value.trim()] : [];
  if (typeof value === 'number' || typeof value === 'boolean') return [`${path}: ${value}`];
  if (Array.isArray(value)) return value.flatMap((v, i) => errorDetails(v, `${path}[${i}]`));
  if (value && typeof value === 'object') return Object.entries(value).flatMap(([k, v]) => errorDetails(v, path ? `${path}.${k}` : k));
  return [];
}

function failureOf(response: Response, text: string): string {
  const status = `HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ''}`;
  let details: string[] = [];
  try { details = errorDetails(JSON.parse(text)); } catch { }
  if (!details.length && text.trim()) details = [text.trim()];
  return details.length ? `${status}: ${details.join('; ')}` : status;
}

async function requestJson(url: string, init: RequestInit, what: string): Promise<Record<string, unknown>> {
  let failure = '';
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    if (attempt > 1) await pause(WAIT_SECONDS[attempt - 2] ?? WAIT_SECONDS[WAIT_SECONDS.length - 1]!);
    try {
      const response = await fetch(url, init);
      const text = await response.text();
      if (!response.ok) { failure = failureOf(response, text); continue; }
      try { return JSON.parse(text) as Record<string, unknown>; } catch { failure = `HTTP ${response.status}: the answer is not JSON: ${text.slice(0, 300)}`; }
    } catch (err) {
      failure = `no answer from the server (${errorText(err)})`;
    }
  }
  throw new Error(clip(`${what} (tried ${ATTEMPTS} times): ${failure}`));
}

async function dynamicsToken(base: string): Promise<string> {
  const body = await requestJson(`https://login.microsoftonline.com/${encodeURIComponent(setting('D365_TENANT_ID'))}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: setting('D365_CLIENT_ID'),
      client_secret: setting('D365_CLIENT_SECRET'),
      scope: `${base}/.default`,
    }),
  }, 'Microsoft Entra refused the sign-in');
  if (typeof body.access_token !== 'string' || !body.access_token) throw new Error('Microsoft Entra answered without an access token.');
  return body.access_token;
}

async function readEntity<T>(base: string, token: string, entity: { set: string; fields: readonly string[] }): Promise<T[]> {
  const rows: T[] = [];
  let url: string | undefined = `${base}/data/${entity.set}?cross-company=true&$select=${entity.fields.join(',')}`;
  while (url) {
    const body = await requestJson(url, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } }, `Dynamics did not return ${entity.set}`);
    if (!Array.isArray(body.value)) throw new Error(`Dynamics did not return ${entity.set}: the answer holds no list of rows.`);
    rows.push(...(body.value as T[]));
    url = typeof body['@odata.nextLink'] === 'string' ? body['@odata.nextLink'] : undefined;
  }
  return rows;
}

async function readDynamics(): Promise<DynamicsData> {
  const base = setting('D365_URL').replace(/\/+$/, '');
  const token = await dynamicsToken(base);
  const employees = await readEntity(base, token, ENTITIES.employees);
  const assignments = await readEntity(base, token, ENTITIES.assignments);
  const positions = await readEntity(base, token, ENTITIES.positions);
  const hierarchies = await readEntity(base, token, ENTITIES.hierarchies);
  const departments = await readEntity(base, token, ENTITIES.departments);
  return { employees, assignments, positions, hierarchies, departments } as DynamicsData;
}

interface Caller { actorId: string | null; scheduled: boolean }

async function callerOf(req: Request): Promise<Caller | null> {
  const key = req.headers.get('x-sync-key');
  if (key) {
    const { data, error } = await admin.rpc('dynamics_sync_key_valid', { p_key: key });
    return !error && data === true ? { actorId: null, scheduled: true } : null;
  }
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) return null;
  const { data: userData, error } = await admin.auth.getUser(token);
  if (error || !userData?.user) return null;
  const { data: profile } = await admin.from('profiles').select('role, must_change_password, deleted_at').eq('user_id', userData.user.id).maybeSingle();
  if (!profile || profile.role !== 'admin' || profile.must_change_password || profile.deleted_at) return null;
  return { actorId: userData.user.id, scheduled: false };
}

async function run(caller: Caller, company: string | null): Promise<Record<string, unknown>> {
  try {
    const all = buildSyncInput(await readDynamics(), riyadhToday());
    const input = company ? forCompany(all, company) : all;
    const { data, error } = await admin.rpc('dynamics_sync_apply', { p_active: input.active, p_ended: input.ended, p_actor: caller.actorId, p_company: company });
    if (error) throw new Error(error.message);
    const reply = data as Record<string, unknown>;
    return { ...reply, skipped: [...input.skipped, ...(Array.isArray(reply.skipped) ? reply.skipped : [])] };
  } catch (err) {
    const reason = company ? `Sync of ${company}: ${errorText(err)}` : errorText(err);
    const { error } = await admin.rpc('dynamics_sync_failed', { p_reason: reason, p_actor: caller.actorId });
    throw new Error(error ? `${reason} (the failure could not be written to Activity: ${error.message})` : reason);
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const caller = await callerOf(req);
  if (!caller) return json({ error: 'IT users only' }, 403);

  if (caller.scheduled) {
    EdgeRuntime.waitUntil(run(caller, null).catch((err) => console.error('Dynamics sync failed:', errorText(err))));
    return json({ started: true }, 202);
  }
  const body = await req.json().catch(() => ({})) as { company?: unknown };
  const company = typeof body.company === 'string' && body.company.trim() ? body.company.trim() : null;
  if (company && !COMPANY_NAMES.includes(company)) return json({ error: `${company} is not one of the 11 companies.` }, 400);
  try {
    return json(await run(caller, company));
  } catch (err) {
    return json({ error: errorText(err) }, 400);
  }
});
