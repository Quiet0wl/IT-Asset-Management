import type { Role } from '@/data/types';

export type Level = 'hidden' | 'view' | 'edit';
export const LEVELS: Level[] = ['hidden', 'view', 'edit'];
export const LEVEL_LABEL: Record<Level, string> = { hidden: 'Hidden', view: 'View', edit: 'View and edit' };

export const PERMISSION_KEYS = [
  'overview',
  'employees.list', 'employees.departments', 'employees.inactive',
  'inventory.stock', 'inventory.assigned', 'inventory.unpaid',
  'acknowledgements',
  'maintenance', 'maintenance.companies', 'maintenance.spending',
  'reports.stock', 'reports.employees',
  'files.company', 'files.it',
  'activity',
  'settings.users', 'settings.recovery', 'settings.suppliers', 'settings.permissions',
  'employee.basic', 'employee.national_id', 'employee.contact', 'employee.items', 'employee.documents', 'employee.actions',
  'item.details', 'item.notes', 'item.it_notes', 'item.holders', 'item.maintenance', 'item.documents', 'item.actions',
] as const;
export type PermissionKey = (typeof PERMISSION_KEYS)[number];
export type Permissions = Record<PermissionKey, Level>;

export type PermissionRole = Role;
export const PERMISSION_ROLES: PermissionRole[] = ['admin', 'viewer', 'procurement_manager', 'procurement'];

export interface PermissionGroup {
  title: string;
  rows: Array<{ key: PermissionKey; label: string; hint?: string }>;
}

export const PERMISSION_GROUPS: PermissionGroup[] = [
  {
    title: 'Pages',
    rows: [
      { key: 'overview', label: 'Overview' },
      { key: 'employees.list', label: 'Employees list' },
      { key: 'employees.departments', label: 'Employees: Departments' },
      { key: 'employees.inactive', label: 'Employees: Inactive, Inactive from HR' },
      { key: 'inventory.stock', label: "Inventory: companies' stock" },
      { key: 'inventory.assigned', label: 'Inventory: Assigned' },
      { key: 'inventory.unpaid', label: 'Inventory: Unpaid stock' },
      { key: 'acknowledgements', label: 'Acknowledgements' },
      { key: 'maintenance', label: 'Maintenance' },
      { key: 'maintenance.companies', label: 'Maintenance: maintenance companies' },
      { key: 'maintenance.spending', label: 'Maintenance: spending report' },
      { key: 'reports.stock', label: 'Reports: Stock report' },
      { key: 'reports.employees', label: 'Reports: Employees report' },
      { key: 'files.company', label: 'Files: company files' },
      { key: 'files.it', label: 'Files: IT policy and SLA' },
      { key: 'activity', label: 'Activity' },
      { key: 'settings.users', label: 'Settings: Users' },
      { key: 'settings.recovery', label: 'Settings: Recovery' },
      { key: 'settings.suppliers', label: 'Settings: Suppliers' },
      { key: 'settings.permissions', label: 'Settings: Permissions' },
    ],
  },
  {
    title: 'Inside the employee page',
    rows: [
      { key: 'employee.basic', label: 'Basic data', hint: 'Name, personnel number, position, department, manager' },
      { key: 'employee.national_id', label: 'National ID' },
      { key: 'employee.contact', label: 'Phone and Email' },
      { key: 'employee.items', label: 'Items held, Held before' },
      { key: 'employee.documents', label: 'Documents' },
      { key: 'employee.actions', label: 'Actions', hint: 'New acknowledgement, Take back, Edit, Make inactive, Delete' },
    ],
  },
  {
    title: 'Inside the item page',
    rows: [
      { key: 'item.details', label: 'Details', hint: 'Type, brand, serial, specification, condition, rating' },
      { key: 'item.notes', label: 'Notes' },
      { key: 'item.it_notes', label: 'IT notes' },
      { key: 'item.holders', label: 'Holder history' },
      { key: 'item.maintenance', label: 'Maintenance history and cost' },
      { key: 'item.documents', label: 'Documents' },
      { key: 'item.actions', label: 'Actions', hint: 'Hand to employee, Move to maintenance, Transfer, Edit, Delete, Print label' },
    ],
  },
];

const row = (letters: string): Permissions => {
  const parts = letters.replace(/\s+/g, '');
  if (parts.length !== PERMISSION_KEYS.length) throw new Error('Wrong number of starting levels');
  return Object.fromEntries(PERMISSION_KEYS.map((key, i) => [key, parts[i] === 'E' ? 'edit' : parts[i] === 'V' ? 'view' : 'hidden'])) as Permissions;
};

export const STARTING_PERMISSIONS: Record<PermissionRole, Permissions> = {
  admin:               row('E   EEE        EEE       E   EEV     VV      EE    V   EEEE      EVVVEE        EEEVVEE'),
  viewer:              row('V   VVV        VVV       V   VVV     VV      VV    -   ----      V-VVV-        VV-VVV-'),
  procurement_manager: row('-   ---        V-V       -   ---     V-      --    -   --V-      ------        VV-----'),
  procurement:         row('-   ---        --V       -   ---     --      --    -   --V-      ------        VV-----'),
};

export const EVERYTHING: Permissions = Object.fromEntries(PERMISSION_KEYS.map((key) => [key, 'edit'])) as Permissions;
export const NOTHING: Permissions = Object.fromEntries(PERMISSION_KEYS.map((key) => [key, 'hidden'])) as Permissions;

export const sees = (p: Permissions, key: PermissionKey): boolean => p[key] !== 'hidden';
export const edits = (p: Permissions, key: PermissionKey): boolean => p[key] === 'edit';
export const seesAny = (p: Permissions, keys: readonly PermissionKey[]): boolean => keys.some((key) => sees(p, key));
export const editsAny = (p: Permissions, keys: readonly PermissionKey[]): boolean => keys.some((key) => edits(p, key));

const NO_COMPANY_KEYS: readonly PermissionKey[] = ['inventory.unpaid', 'files.it', 'settings.users', 'settings.recovery', 'settings.suppliers', 'settings.permissions'];
export const seesCompanies = (p: Permissions): boolean => seesAny(p, PERMISSION_KEYS.filter((key) => !NO_COMPANY_KEYS.includes(key)));

export const PAGE_KEYS = {
  overview: ['overview'],
  employees: ['employees.list', 'employees.departments', 'employees.inactive'],
  employee: ['employee.basic', 'employee.national_id', 'employee.contact', 'employee.items', 'employee.documents', 'employee.actions'],
  inventory: ['inventory.stock', 'inventory.assigned', 'inventory.unpaid'],
  item: ['item.details', 'item.notes', 'item.it_notes', 'item.holders', 'item.maintenance', 'item.documents', 'item.actions'],
  acknowledgements: ['acknowledgements'],
  document: ['acknowledgements', 'employee.documents', 'item.documents'],
  maintenance: ['maintenance', 'maintenance.companies', 'maintenance.spending'],
  reports: ['reports.stock', 'reports.employees'],
  files: ['files.company', 'files.it'],
  activity: ['activity'],
} as const satisfies Record<string, readonly PermissionKey[]>;
