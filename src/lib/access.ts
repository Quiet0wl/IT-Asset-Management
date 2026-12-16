import type { DemoRole } from '@/data/source';
import type { Role } from '@/data/types';
import { PAGE_KEYS, seesAny, type PermissionKey, type Permissions } from './permissions';

export const ROLE_LABEL: Record<Role, string> = {
  admin: 'IT',
  viewer: 'Viewer',
  procurement_manager: 'Procurement manager',
  procurement: 'Procurement',
};
export const ROLES: Role[] = ['admin', 'viewer', 'procurement_manager', 'procurement'];
export const DEMO_ROLES: Array<{ role: DemoRole; label: string }> = [
  { role: 'owner', label: 'Admin' },
  { role: 'admin', label: 'IT' },
  { role: 'viewer', label: 'Viewer' },
];

export const SETTINGS_TABS: Array<{ to: string; label: string; key: PermissionKey | 'it' }> = [
  { to: '/settings/companies', label: 'Companies and branding', key: 'it' },
  { to: '/settings/suppliers', label: 'Suppliers', key: 'settings.suppliers' },
  { to: '/settings/users', label: 'Users', key: 'settings.users' },
  { to: '/settings/permissions', label: 'Permissions', key: 'settings.permissions' },
  { to: '/settings/import', label: 'Import from Excel', key: 'it' },
  { to: '/settings/recovery', label: 'Recovery', key: 'settings.recovery' },
];

export interface Access { levels: Permissions; isIt: boolean }

const opensTab = ({ levels, isIt }: Access, key: PermissionKey | 'it'): boolean => (key === 'it' ? isIt : levels[key] !== 'hidden');

const PAGES: Array<[RegExp, readonly PermissionKey[]]> = [
  [/^\/$/, PAGE_KEYS.overview],
  [/^\/employees$/, PAGE_KEYS.employees],
  [/^\/employees\/[^/]+$/, PAGE_KEYS.employee],
  [/^\/inactive-from-hr$/, ['employees.inactive']],
  [/^\/inventory$/, PAGE_KEYS.inventory],
  [/^\/items\/[^/]+$/, PAGE_KEYS.item],
  [/^\/acknowledgements$/, PAGE_KEYS.acknowledgements],
  [/^\/acknowledgements\/[^/]+$/, PAGE_KEYS.document],
  [/^\/maintenance$/, PAGE_KEYS.maintenance],
  [/^\/reports$/, PAGE_KEYS.reports],
  [/^\/files$/, PAGE_KEYS.files],
  [/^\/activity$/, PAGE_KEYS.activity],
  [/^\/trash$/, ['settings.recovery']],
];

export function canOpen(access: Access, path: string): boolean {
  if (path === '/settings') return SETTINGS_TABS.some((tab) => opensTab(access, tab.key));
  const tab = SETTINGS_TABS.find((s) => path === s.to || path.startsWith(`${s.to}/`));
  if (tab) return opensTab(access, tab.key);
  const page = PAGES.find(([pattern]) => pattern.test(path));
  return page ? seesAny(access.levels, page[1]) : false;
}

export function homeOf(access: Access, nav: readonly { to: string }[]): string | null {
  return [...nav.map((page) => page.to), '/files', '/settings'].find((to) => canOpen(access, to)) ?? null;
}
