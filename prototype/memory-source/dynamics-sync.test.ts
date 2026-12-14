import { beforeEach, describe, expect, it } from 'vitest';
import type { DataSource } from '@/data/source';
import type { ActivityFilter, Company, Employee, Item } from '@/data/types';
import { buildSyncInput, companyOf, dynamicsDate, forCompany, type DynamicsData } from '../../supabase/functions/dynamics-sync/employees.ts';
import { createMemorySource } from './index';

const FOREVER = '2154-12-31T23:59:59Z';
const TODAY = '2026-11-30';
const person = (number: string, name: string, entity: string, extra: Record<string, unknown> = {}) => ({
  PersonnelNumber: number, Name: name, EmploymentLegalEntityId: entity, PrimaryContactEmail: '', PrimaryContactPhone: '', EmploymentStartDate: '2024-01-14T21:00:00Z', EmploymentEndDate: FOREVER, ...extra,
});
const data = (employees: DynamicsData['employees'], more: Partial<DynamicsData> = {}): DynamicsData => ({ employees, assignments: [], positions: [], hierarchies: [], departments: [], ...more });

describe('Dynamics rules (as the HR clean-up script)', () => {
  it('matches the companies by their Dynamics codes and names', () => {
    expect(['NUKHBAWI', 'MDD', 'RSM', 'r brand', 'شركة النخبوي القابضة', 'NWA', 'XYZ'].map(companyOf)).toEqual(['Nukhbawi', 'Midad', 'Rasm', 'Rasm', 'Nukhbawi', 'Nawa', '']);
  });

  it('skips CONS, DAT, 9999, unknown companies, rows with no name or no personnel number', () => {
    const input = buildSyncInput(data([
      person('ZZP0001', 'Kept', 'NUKHBAWI'), person('ZZP0002', 'Consultant', 'CONS'), person('ZZP0003', 'Data', 'DAT'), person('9999', 'Placeholder', 'NUKHBAWI'),
      person('ZZP0004', 'Elsewhere', 'XYZ'), person('ZZP0005', 'N/A', 'NUKHBAWI'), person('', 'No number', 'NUKHBAWI'),
    ]), TODAY);
    expect(input.active.map((e) => e.name)).toEqual(['Kept']);
    expect(input.skipped.map((s) => [s.name, s.company, s.reason])).toEqual([
      ['Consultant', 'CONS', 'It is on the list of records the sync leaves out.'], ['Data', 'DAT', 'It is on the list of records the sync leaves out.'],
      ['Placeholder', 'Nukhbawi', 'It is on the list of records the sync leaves out.'], ['Elsewhere', 'XYZ', 'Its company is not one of the companies of the site.'],
      ['N/A', 'Nukhbawi', 'It has no name.'], ['No number', 'Nukhbawi', 'It has no personnel number.'],
    ]);
  });

  it('keeps every value as Dynamics gives it; only the personnel number is written the script\'s way', () => {
    const [row] = buildSyncInput(data([person(' zzp 0001 ', 'mohammed AL-harbi', 'NUKHBAWI', { PrimaryContactPhone: '0501234567', PrimaryContactEmail: 'Mixed@Example.com' })]), TODAY).active;
    expect(row).toMatchObject({ company: 'Nukhbawi', employee_number: 'ZZP0001', name: 'mohammed AL-harbi', phone: '0501234567', email: 'Mixed@Example.com', joined_on: '2024-01-15' });
  });

  it('reads the day in Riyadh, and the "never" date as no date', () => {
    expect([dynamicsDate('2024-01-14T21:00:00Z'), dynamicsDate('2024-01-15T00:00:00Z'), dynamicsDate(FOREVER), dynamicsDate(null)]).toEqual(['2024-01-15', '2024-01-15', null, null]);
  });

  it('takes position, department, job and manager from the current primary position', () => {
    const input = buildSyncInput(data([person('ZZP0001', 'Worker', 'NUKHBAWI'), person('ZZP0009', 'The Manager', 'NUKHBAWI')], {
      assignments: [
        { PositionId: 'OLD', PersonnelNumber: 'ZZP0001', IsPrimaryPosition: 'Yes', ValidFrom: '2020-01-01T00:00:00Z', ValidTo: '2023-01-01T00:00:00Z' },
        { PositionId: 'P1', PersonnelNumber: 'ZZP0001', IsPrimaryPosition: 'Yes', ValidFrom: '2023-01-01T00:00:00Z', ValidTo: FOREVER },
        { PositionId: 'P9', PersonnelNumber: 'ZZP0009', IsPrimaryPosition: 'Yes', ValidFrom: '2020-01-01T00:00:00Z', ValidTo: FOREVER },
      ],
      positions: [{ PositionId: 'P1', Description: 'Designer', DepartmentNumber: '4010', JobId: 'Design', ValidFrom: '2020-01-01T00:00:00Z', ValidTo: FOREVER }],
      hierarchies: [{ PositionId: 'P1', ParentPositionId: 'P9', HierarchyTypeName: 'Line', ValidFrom: '2020-01-01T00:00:00Z', ValidTo: FOREVER }],
      departments: [{ OperatingUnitNumber: '4010', Name: 'Creative' }],
    }), TODAY);
    expect(input.active.find((e) => e.employee_number === 'ZZP0001')).toMatchObject({ position: 'Designer', department: 'Creative', department_number: '4010', job: 'Design', manager_name: 'The Manager', manager_number: 'ZZP0009' });
  });

  it('keeps one company\'s rows for a sync of that company', () => {
    const input = buildSyncInput(data([
      person('ZZP0001', 'Nukhbawi One', 'NUKHBAWI'), person('ZZF0001', 'Lamsa One', 'LAMSA'),
      person('ZZP0002', 'Nukhbawi Left', 'NUKHBAWI', { EmploymentEndDate: '2026-11-20T00:00:00Z' }), person('ZZF0002', 'Lamsa Left', 'LAMSA', { EmploymentEndDate: '2026-11-20T00:00:00Z' }),
    ]), TODAY);
    const nukhbawi = forCompany(input, 'Nukhbawi');
    expect(nukhbawi.active.map((e) => e.name)).toEqual(['Nukhbawi One']);
    expect(nukhbawi.ended.map((e) => e.employee_number)).toEqual(['ZZP0002']);
  });

  it('separates ended employments, and keeps the most complete of two rows', () => {
    const input = buildSyncInput(data([
      person('ZZP0001', 'Left', 'NUKHBAWI', { EmploymentEndDate: '2026-11-20T00:00:00Z' }),
      person('ZZP0002', 'Notice period', 'NUKHBAWI', { EmploymentEndDate: '2026-12-31T00:00:00Z' }),
      person('ZZP0003', 'Twice', 'NUKHBAWI'), person('ZZP0003', 'Twice', 'NUKHBAWI', { PrimaryContactEmail: 'twice@example.com' }),
    ]), TODAY);
    expect(input.ended).toEqual([{ company: 'Nukhbawi', employee_number: 'ZZP0001', ended_on: '2026-11-20', name: 'Left' }]);
    expect(input.active.map((e) => [e.employee_number, e.email])).toEqual([['ZZP0002', ''], ['ZZP0003', 'twice@example.com']]);
  });
});

const company = (id: string, name: string): Company => ({ id, name, code: name.toUpperCase(), color: '#666666', sortOrder: 1, logoPath: null, legalName: '' });
const ts = '2026-01-01T00:00:00.000Z';
const employee = (id: string, name: string, employeeNumber: string, companyId = 'co-1'): Employee => ({
  id, companyId, name, employeeNumber, email: '', phone: '', nationalId: '', department: '', position: '', managerName: '', managerNumber: '', positionAr: '', departmentNumber: '', job: '', status: 'active',
  joinedOn: '2024-01-15', leftOn: null, hrInactive: false, hrInactiveOn: null, createdAt: ts, updatedAt: ts,
});
const item: Item = { id: 'i-1', companyId: 'co-1', supplierId: null, kind: 'device', category: '', name: 'MacBook Pro 14', brand: '', model: '', serial: 'ZZSER1', specs: '', condition: 'used', rating: '', color: '', status: 'assigned', source: 'manual', notes: '', createdAt: ts, updatedAt: ts };
const filter: ActivityFilter = { companyId: null, search: '', source: '', action: '', entityType: '', entityId: '', employeeId: '', actorId: '', from: '', to: '' };

describe('memory data source: sync from Dynamics', () => {
  let db: DataSource;
  const dynamics = data([
    person('ZZP0001', 'Sara Changed', 'NUKHBAWI'),
    person('ZZP0002', 'Omar', 'NUKHBAWI', { EmploymentEndDate: '2026-11-25T00:00:00Z' }),
    person('ZZP0004', 'New Person', 'NUKHBAWI'),
  ]);
  beforeEach(async () => {
    db = createMemorySource({
      companies: [company('co-1', 'Nukhbawi'), company('co-2', 'Lamsa')],
      employees: [employee('e-1', 'Sara', 'ZZP0001'), employee('e-2', 'Omar', 'ZZP0002'), employee('e-3', 'Hana', 'ZZP0003'), employee('e-4', 'Lamsa Person', 'ZZF0001', 'co-2')],
      items: [item],
      assignments: [{ id: 'a-1', itemId: 'i-1', employeeId: 'e-2', employeeName: 'Omar', custodyFormId: null, assignedOn: '2025-01-01', returnedOn: null, conditionOut: 'used', conditionIn: null, returnReason: null, createdAt: ts }],
      custodyForms: [], custodyItems: [], activity: [], users: [], dynamics,
    });
    await db.auth.signIn('admin@example.com', 'secret12');
    await db.auth.setDemoRole!('admin');
  });

  it('adds, updates and marks in one run, written as one entry with its lines', async () => {
    expect(await db.dynamics.sync()).toEqual({ added: 1, updated: 1, marked: 2, cleared: 0, inTrash: 0, skipped: [] });
    expect((await db.employees.get('e-1'))?.name).toBe('Sara Changed');
    expect((await db.employees.list('co-1')).some((e) => e.name === 'New Person' && e.status === 'active')).toBe(true);
    expect(await db.employees.get('e-2')).toMatchObject({ status: 'active', hrInactive: true, hrInactiveOn: '2026-11-25' });
    expect(await db.employees.get('e-3')).toMatchObject({ hrInactive: true, hrInactiveOn: null });
    expect((await db.employees.get('e-4'))?.hrInactive).toBe(false);
    const { entries } = await db.activity.list(filter, { limit: 50 });
    const entry = entries.find((e) => e.action === 'synced')!;
    expect(entry.details).toMatchObject({ added: 1, updated: 1, marked: 2 });
    const lines = (await db.activity.list({ ...filter, batchId: entry.id }, { limit: 50 })).entries;
    expect(lines.map((e) => e.action).sort()).toEqual(['created', 'hr_marked_inactive', 'hr_marked_inactive', 'updated']);
    expect(await db.dynamics.sync()).toEqual({ added: 0, updated: 0, marked: 0, cleared: 0, inTrash: 0, skipped: [] });
  });

  it('lists the marked with what they hold; Approve inactive and Keep active', async () => {
    await db.dynamics.sync();
    const list = await db.employees.listInactiveFromHr();
    expect(list.employees.map((e) => e.name)).toEqual(['Hana', 'Omar']);
    expect(list.holdings.map((h) => [h.employeeId, h.item.id])).toEqual([['e-2', 'i-1']]);
    await db.employees.approveInactive('e-2', '2026-11-25');
    expect(await db.employees.get('e-2')).toMatchObject({ status: 'left', leftOn: '2026-11-25', hrInactive: false });
    expect((await db.items.get('i-1'))?.status).toBe('in_stock');
    await db.employees.keepActive('e-3');
    expect(await db.employees.get('e-3')).toMatchObject({ status: 'active', hrInactive: false });
    expect((await db.dynamics.sync()).marked).toBe(0);
    expect((await db.employees.listInactiveFromHr()).employees).toEqual([]);
  });

  it('is for IT users only', async () => {
    await db.auth.setDemoRole!('viewer');
    await expect(db.dynamics.sync()).rejects.toThrow(/permission/);
  });

  it('reports who was read and not added: left out by the rules, ended and not in the site, or in Recovery', async () => {
    const other = createMemorySource({
      companies: [company('co-1', 'Nukhbawi')], employees: [employee('e-1', 'Sara', 'ZZP0001')], items: [], assignments: [], custodyForms: [], custodyItems: [], activity: [], users: [],
      dynamics: data([
        person('ZZP0001', 'Sara', 'NUKHBAWI'), person('ZZP0007', 'Gone Before', 'NUKHBAWI', { EmploymentEndDate: '2026-11-20T00:00:00Z' }),
        person('ZZP0008', 'Consultant', 'CONS'), person('ZZP0009', 'Deleted Here', 'NUKHBAWI'),
      ]),
    });
    await other.auth.signIn('admin@example.com', 'secret12');
    await other.auth.setDemoRole!('admin');
    const leftOut = { name: 'Consultant', employeeNumber: 'ZZP0008', company: 'CONS', reason: 'It is on the list of records the sync leaves out.' };
    const ended = { name: 'Gone Before', employeeNumber: 'ZZP0007', company: 'Nukhbawi', reason: 'Its employment has ended.' };
    expect(await other.dynamics.sync()).toMatchObject({ added: 1, skipped: [leftOut, ended] });
    const added = (await other.employees.list('co-1')).find((e) => e.employeeNumber === 'ZZP0009')!;
    await other.employees.remove(added.id);
    expect(await other.dynamics.sync()).toMatchObject({
      added: 0, inTrash: 1,
      skipped: [leftOut, { name: 'Deleted Here', employeeNumber: 'ZZP0009', company: 'Nukhbawi', reason: 'It is in Recovery: deleted in the site.' }, ended],
    });
  });
});

describe('memory data source: sync of one company', () => {
  let db: DataSource;
  beforeEach(async () => {
    db = createMemorySource({
      companies: [company('co-1', 'Nukhbawi'), company('co-2', 'Lamsa')],
      employees: [employee('e-1', 'Sara', 'ZZP0001'), employee('e-2', 'Hana', 'ZZP0003'), employee('e-3', 'Lamsa Person', 'ZZF0001', 'co-2'), employee('e-4', 'Lamsa Gone', 'ZZF0009', 'co-2')],
      items: [], assignments: [], custodyForms: [], custodyItems: [], activity: [], users: [],
      dynamics: data([person('ZZP0001', 'Sara Changed', 'NUKHBAWI'), person('ZZP0004', 'New Person', 'NUKHBAWI'), person('ZZF0001', 'Lamsa Changed', 'LAMSA'), person('ZZF0005', 'Lamsa New', 'LAMSA')]),
    });
    await db.auth.signIn('admin@example.com', 'secret12');
    await db.auth.setDemoRole!('admin');
  });

  it('brings in, updates and marks only that company\'s people; the other company is left as it is', async () => {
    expect(await db.dynamics.sync('Nukhbawi')).toEqual({ added: 1, updated: 1, marked: 1, cleared: 0, inTrash: 0, skipped: [] });
    expect((await db.employees.get('e-1'))?.name).toBe('Sara Changed');
    expect((await db.employees.get('e-2'))?.hrInactive).toBe(true);
    expect(await db.employees.get('e-3')).toMatchObject({ name: 'Lamsa Person', hrInactive: false });
    expect((await db.employees.get('e-4'))?.hrInactive).toBe(false);
    expect((await db.employees.list('co-2')).map((e) => e.name).sort()).toEqual(['Lamsa Gone', 'Lamsa Person']);
    const { entries } = await db.activity.list(filter, { limit: 50 });
    expect(entries.find((e) => e.action === 'synced')?.details).toMatchObject({ company: 'Nukhbawi', added: 1 });
  });

  it('refuses a company that is not one of the 11, and says so when Dynamics has nobody of the company', async () => {
    await expect(db.dynamics.sync('Nowhere')).rejects.toThrow(/not one of the 11 companies/);
    await expect(db.dynamics.sync('Rakeez')).rejects.toThrow('Sync of Rakeez: Dynamics returned no employee of Rakeez, so nothing was changed.');
    expect((await db.employees.get('e-1'))?.name).toBe('Sara');
  });
});
