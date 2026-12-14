import type { PermissionsApi } from '@/data/source';
import { LEVELS, PERMISSION_KEYS, PERMISSION_ROLES, type PermissionRole, type Permissions } from '@/lib/permissions';
import type { MemoryStore } from './store';

export function permissionsApi(store: MemoryStore): PermissionsApi {
  const reachable = (role: PermissionRole, edit: boolean): boolean =>
    Boolean(store.role()) && (store.profile?.isOwner === true || (role !== 'admin' && (edit ? store.edits('settings.permissions') : store.sees('settings.permissions'))));
  return {
    async mine() {
      return { ...store.levels() };
    },
    async list() {
      const out: Partial<Record<PermissionRole, Permissions>> = {};
      for (const role of PERMISSION_ROLES) if (reachable(role, false)) out[role] = { ...store.rolePermissions[role] };
      return out;
    },
    async set(role, key, level) {
      if (!PERMISSION_KEYS.includes(key) || !LEVELS.includes(level)) throw new Error('Unknown permission.');
      if (!reachable(role, true)) throw new Error('You cannot do this.');
      store.rolePermissions = { ...store.rolePermissions, [role]: { ...store.rolePermissions[role], [key]: level } };
    },
  };
}
