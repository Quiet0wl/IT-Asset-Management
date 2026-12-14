import type { PermissionsApi } from '../source';
import { NOTHING, PERMISSION_KEYS, type Level, type PermissionKey, type PermissionRole, type Permissions } from '@/lib/permissions';
import { supabase, unwrap } from './client';

const toPermissions = (levels: Partial<Record<string, Level>>): Permissions =>
  Object.fromEntries(PERMISSION_KEYS.map((key) => [key, levels[key] ?? NOTHING[key]])) as Permissions;

export const permissions: PermissionsApi = {
  async mine() {
    return toPermissions(unwrap(await supabase.rpc('my_permissions')) as Record<string, Level>);
  },
  async list() {
    const rows = unwrap(await supabase.from('role_permissions').select('role, key, level').returns<Array<{ role: PermissionRole; key: PermissionKey; level: Level }>>());
    const byRole: Partial<Record<PermissionRole, Partial<Record<string, Level>>>> = {};
    for (const row of rows) (byRole[row.role] ??= {})[row.key] = row.level;
    return Object.fromEntries(Object.entries(byRole).map(([role, levels]) => [role, toPermissions(levels)])) as Partial<Record<PermissionRole, Permissions>>;
  },
  async set(role, key, level) {
    const rows = unwrap(await supabase.from('role_permissions').update({ level }).eq('role', role).eq('key', key).select('key').returns<Array<{ key: string }>>());
    if (!rows.length) throw new Error('You cannot do this.');
  },
};
