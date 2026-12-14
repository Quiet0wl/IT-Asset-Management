import { describe, expect, it } from 'vitest';
import type { CustodyForm } from '@/data/types';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { canOpen, homeOf, type Access } from './access';
import { EVERYTHING, NOTHING, PERMISSION_KEYS, PERMISSION_ROLES, STARTING_PERMISSIONS, type PermissionRole } from './permissions';
import { documentLabel } from './format';
import { sortRows } from './list-filters';
import { personnelOrder } from './personnel';

describe('personnel numbers', () => {
  it('sort employees (E) first, then trainees (T), then contracts (C), each from the lowest number', () => {
    const numbers = ['ZZC0002', 'ZZT0003', 'ZZE0100', 'ZZE0028', '', 'ZZC0001', 'ZZE0003'];
    const sorted = sortRows(numbers.map((n) => ({ n })), { key: 'n', dir: 'asc' }, { n: (row) => personnelOrder(row.n) }).map((row) => row.n);
    expect(sorted).toEqual(['ZZE0003', 'ZZE0028', 'ZZE0100', 'ZZT0003', 'ZZC0001', 'ZZC0002', '']);
  });
});

describe('what each role opens', () => {
  const access = (role: PermissionRole): Access => ({ levels: STARTING_PERMISSIONS[role], isIt: role === 'admin' });
  const nav = [{ to: '/' }, { to: '/employees' }, { to: '/inventory' }];

  it('opens the pages of the starting permissions', () => {
    expect(['/', '/employees', '/inventory', '/maintenance', '/files', '/settings/users', '/settings/recovery', '/settings/permissions', '/settings/companies'].every((p) => canOpen(access('admin'), p))).toBe(true);
    expect([canOpen(access('viewer'), '/reports'), canOpen(access('viewer'), '/activity'), canOpen(access('viewer'), '/settings/recovery'), canOpen(access('viewer'), '/settings'), canOpen(access('viewer'), '/files')]).toEqual([true, false, false, false, true]);
    for (const role of ['procurement_manager', 'procurement'] as const) {
      expect([canOpen(access(role), '/inventory'), canOpen(access(role), '/items/x'), canOpen(access(role), '/'), canOpen(access(role), '/employees'), canOpen(access(role), '/settings/suppliers'), canOpen(access(role), '/settings/companies'), homeOf(access(role), nav)]).toEqual([true, true, false, false, true, false, '/inventory']);
    }
    expect(canOpen(access('procurement_manager'), '/reports')).toBe(true);
    expect(canOpen(access('procurement'), '/reports')).toBe(false);
  });

  it('opens nothing with no permissions, and everything for the owner', () => {
    expect(homeOf({ levels: NOTHING, isIt: false }, nav)).toBeNull();
    expect(['/', '/activity', '/settings/permissions'].every((p) => canOpen({ levels: EVERYTHING, isIt: true }, p))).toBe(true);
  });
});

describe('starting permissions', () => {
  it('are the same in the app and in the database seed', () => {
    const sql = readFileSync(resolve(__dirname, '../../supabase/migrations/20261213000026_permissions_maintenance_files.sql'), 'utf8');
    for (const role of PERMISSION_ROLES) {
      const letters = new RegExp(`\\('${role}',\\s*'([^']+)'\\)`).exec(sql)?.[1]?.replace(/ /g, '');
      const app = PERMISSION_KEYS.map((key) => ({ hidden: '-', view: 'V', edit: 'E' })[STARTING_PERMISSIONS[role][key]]).join('');
      expect(letters, role).toBe(app);
    }
    const keys = /cross join unnest\(array\[([^\]]+)\]/.exec(sql)?.[1]?.match(/'([^']+)'/g)?.map((k) => k.slice(1, -1));
    expect(keys).toEqual(PERMISSION_KEYS);
  });
});

describe('who is shown that an acknowledgement has no signed copy', () => {
  const form = (id: string, issuedOn: string, status: CustodyForm['status'], fromImport = false, kind: CustodyForm['kind'] = 'legacy'): CustodyForm => ({
    id, companyId: 'co', employeeId: 'e', employeeName: 'Sample', number: issuedOn < '2027' ? 'N/A' : 'X-2027-0001', cancelledNumber: null, kind, status, origin: 'generated', issuedOn, generatedPath: null,
    signedPath: null, signedOn: null, needsReview: false, intake: null, notes: '', linkedFormId: null, supersededByFormId: null, fromCompanyId: null, sourceFile: null, fromImport, imported: fromImport, createdAt: '', updatedAt: '',
  });
  it('names a document without a number by its kind and date', () => {
    expect(documentLabel(form('x', '2026-03-02', 'signed'))).toBe('Acknowledgement of 2 Mar 2026');
    expect(documentLabel(form('y', '2027-02-01', 'signed', false, 'acknowledgement'))).toBe('X-2027-0001');
  });
});
