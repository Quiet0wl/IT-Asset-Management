import { beforeEach, describe, expect, it } from 'vitest';
import type { DataSource } from '@/data/source';
import type { ActivityFilter, Company, Employee, Item } from '@/data/types';
import { createMemorySource } from './index';

const company = (id: string, name: string): Company => ({ id, name, code: name.toUpperCase(), color: '#666666', sortOrder: 1, logoPath: null, legalName: '' });
const ts = '2026-01-01T00:00:00.000Z';
const employee = (id: string, name: string, employeeNumber: string, companyId = 'co-1'): Employee => ({
  id, companyId, name, employeeNumber, email: '', phone: '', nationalId: '', department: '', position: '', managerName: '', managerNumber: '', positionAr: '', departmentNumber: '', job: '', status: 'active',
  joinedOn: null, leftOn: null, hrInactive: false, hrInactiveOn: null, createdAt: ts, updatedAt: ts,
});
const item = (id: string, name: string, serial: string | null, companyId = 'co-1'): Item => ({
  id, companyId, supplierId: null, kind: 'device', category: '', name, brand: '', model: '', serial, specs: '', condition: 'used', rating: '', color: '',
  status: 'in_stock', source: 'manual', notes: '', createdAt: ts, updatedAt: ts,
});
const signed = new File(['x'], 'signed.pdf', { type: 'application/pdf' });
const filter: ActivityFilter = { companyId: null, search: '', source: '', action: '', entityType: '', entityId: '', employeeId: '', actorId: '', from: '', to: '' };
const input = (name: string, serial: string) => ({ kind: 'device' as const, category: '', name, brand: '', model: '', serial, specs: '', condition: 'used' as const, rating: '', color: '', notes: '' });

function seed(): DataSource {
  return createMemorySource({
    companies: [company('co-1', 'Nukhbawi'), company('co-2', 'Lamsa')],
    employees: [employee('e-1', 'Sara', 'ZZE0001'), employee('e-2', 'Omar', 'ZZE0002'), employee('e-3', 'Hana', 'ZZE0003', 'co-2')],
    items: [item('i-1', 'MacBook Pro 14', 'C02XK1R2JGH5'), item('i-2', 'Magic Mouse', 'MM2X7Q4R9'), item('i-3', 'iPhone 15', null), item('i-4', 'Dell XPS', 'DX13', 'co-2')],
    assignments: [], custodyForms: [], custodyItems: [], activity: [], users: [],
  });
}

describe('memory data source: roles, Trash, hand-overs and the imported data', () => {
  let db: DataSource;
  beforeEach(async () => {
    db = seed();
    await db.auth.signIn('admin@example.com', 'secret12');
  });
  const status = async (id: string) => (await db.items.get(id))?.status;
  const give = (employeeId: string, itemIds: string[], issuedOn: string) => db.custody.create({ employeeId, items: itemIds.map((itemId) => ({ itemId, condition: 'used' })), issuedOn, notes: '' });
  const open = async (itemId: string) => (await db.assignments.listForItems([itemId])).find((a) => a.returnedOn === null);
  const importHeld = async (serial: string) => {
    await db.imports.assignedItem({ companyId: 'co-1', employeeNumber: 'ZZE0001', assignedOn: '2025-03-01', input: input('Old monitor', serial), ordinal: 1 });
    return (await db.items.findBySerialKeys([serial]))[0]!;
  };

  it('puts a hand-over on hold until the signed copy whatever its date; only the number depends on the year', async () => {
    const before = await give('e-1', ['i-1'], '2026-12-31');
    expect(before).toMatchObject({ number: 'N/A', kind: 'legacy', fromImport: false });
    expect(await status('i-1')).toBe('on_hold');
    await expect(give('e-1', ['i-2'], '2026-12-31')).rejects.toThrow(/awaiting its signed copy/);
    await db.custody.uploadSigned(before.id, signed, '2027-01-02');
    expect(await status('i-1')).toBe('assigned');
    const from2027 = await give('e-2', ['i-3'], '2027-01-01');
    expect([from2027.number, from2027.fromImport, await status('i-3')]).toEqual(['NUKHBAWI-2027-0001', false, 'on_hold']);
  });

  it('gives an imported item held with no acknowledgement a document of its own, and keeps it Assigned', async () => {
    const monitor = await importHeld('MON1');
    expect((await open(monitor.id))?.custodyFormId).toBeNull();
    await expect(give('e-1', [monitor.id, 'i-1'], '2026-12-06')).rejects.toThrow(/acknowledgement of their own/);
    const form = await give('e-1', [monitor.id], '2026-12-06');
    expect(form).toMatchObject({ fromImport: true, imported: false, number: 'N/A' });
    expect(await open(monitor.id)).toMatchObject({ employeeId: 'e-1', custodyFormId: form.id, assignedOn: '2025-03-01' });
    expect(await status(monitor.id)).toBe('assigned');
    expect(await status((await give('e-1', ['i-1'], '2026-12-07')).id)).toBeUndefined();
    expect((await db.custody.uploadSigned(form.id, signed, '2026-12-08')).status).toBe('signed');
    expect(await status(monitor.id)).toBe('assigned');
  });

  it('leaves the items with the employee when the document of imported data is cancelled', async () => {
    const monitor = await importHeld('MON2');
    const form = await give('e-1', [monitor.id], '2026-12-06');
    expect((await db.custody.cancel(form.id)).status).toBe('void');
    expect(await status(monitor.id)).toBe('assigned');
    expect(await open(monitor.id)).toMatchObject({ employeeId: 'e-1', custodyFormId: null });
  });

  it('imports an unsigned document dated before 2027 as Assigned and marked, and one dated from 2027 on hold', async () => {
    const document = (issuedOn: string, serial: string) => ({ companyId: 'co-1', employeeNumber: 'ZZE0002', issuedOn, signed: false, sourceFile: null, file: null, items: [{ input: input('Imported laptop', serial), ackCondition: 'used' as const, ordinal: 1 }] });
    const old = await db.imports.legacyDocument(document('2026-10-01', 'IMPA'));
    expect(await db.custody.get(old.formId)).toMatchObject({ fromImport: true, imported: true, status: 'draft', number: 'N/A' });
    expect((await db.items.findBySerialKeys(['IMPA']))[0]?.status).toBe('assigned');
    const later = await db.imports.legacyDocument(document('2027-02-01', 'IMPB'));
    expect((await db.custody.get(later.formId))?.fromImport).toBe(false);
    expect((await db.items.findBySerialKeys(['IMPB']))[0]?.status).toBe('on_hold');
  });

  it('takes an item back to stock with no return form, and cancels an unsigned acknowledgement left empty', async () => {
    const kept = await give('e-1', ['i-2'], '2026-12-02');
    await db.custody.uploadSigned(kept.id, signed, '2026-12-03');
    const unsigned = await give('e-1', ['i-1'], '2026-12-04');
    await db.custody.takeBack([{ itemId: 'i-1', condition: 'used' }, { itemId: 'i-2', condition: 'used' }], '2026-12-10');
    expect([await status('i-1'), await status('i-2')]).toEqual(['in_stock', 'in_stock']);
    expect((await db.custody.get(unsigned.id))?.status).toBe('void');
    expect((await db.custody.get(kept.id))?.status).toBe('signed');
    expect((await db.assignments.listForItems(['i-2']))[0]).toMatchObject({ returnedOn: '2026-12-10', returnReason: 'manual' });
    await expect(db.custody.takeBack([{ itemId: 'i-1', condition: 'used' }], '2026-12-11')).rejects.toThrow(/not held by anyone/);
  });

  it('refuses to take back an item that waits on a return form', async () => {
    await db.custody.uploadSigned((await give('e-1', ['i-1'], '2027-03-10')).id, signed, '2027-03-11');
    await db.custody.createReturn({ employeeId: 'e-1', itemIds: ['i-1'], issuedOn: '2027-04-01', notes: '' });
    await expect(db.custody.takeBack([{ itemId: 'i-1', condition: 'used' }], '2027-04-02')).rejects.toThrow(/return form is pending/);
  });

  it('transfers with one acknowledgement and no return form: the item waits on hold under the new employee', async () => {
    await db.custody.uploadSigned((await give('e-1', ['i-1'], '2026-12-01')).id, signed, '2026-12-02');
    const acknowledgement = await db.custody.createTransfer({ itemIds: ['i-1'], toEmployeeId: 'e-2', issuedOn: '2026-12-05', notes: '' });
    expect(acknowledgement).toMatchObject({ employeeId: 'e-2', number: 'N/A', linkedFormId: null, fromImport: false });
    expect((await db.custody.list('co-1')).some((f) => f.kind === 'return')).toBe(false);
    expect(await open('i-1')).toMatchObject({ employeeId: 'e-2', custodyFormId: acknowledgement.id });
    expect(await status('i-1')).toBe('on_hold');
    await db.custody.uploadSigned(acknowledgement.id, signed, '2026-12-06');
    expect(await status('i-1')).toBe('assigned');
  });

  it('makes an employee inactive: everything goes to stock, pending documents are cancelled, and they can be made active again', async () => {
    const unsigned = await give('e-1', ['i-1', 'i-2'], '2026-12-01');
    expect(await db.employees.deactivate('e-1', '2026-12-20')).toMatchObject({ status: 'left', leftOn: '2026-12-20' });
    expect([await status('i-1'), await status('i-2')]).toEqual(['in_stock', 'in_stock']);
    expect((await db.custody.get(unsigned.id))?.status).toBe('void');
    expect((await db.assignments.listForItems(['i-1']))[0]?.returnReason).toBe('employee_left');
    await expect(db.employees.deactivate('e-1', '2026-12-21')).rejects.toThrow(/already inactive/);
    expect((await db.employees.reactivate('e-1')).status).toBe('active');
    expect(await open('i-1')).toBeUndefined();
  });

  it('keeps what is deleted in the Trash, restores it, and refuses to delete an item that is with an employee', async () => {
    await give('e-1', ['i-1'], '2026-12-01');
    await db.employees.remove('e-1');
    expect([await db.employees.get('e-1'), await status('i-1')]).toEqual([null, 'in_stock']);
    await db.items.remove('i-4');
    await expect(give('e-3', ['i-4'], '2026-12-02')).rejects.toThrow(/not found/i);
    const supplier = await db.suppliers.create('Sample Supplier');
    await db.suppliers.remove(supplier.id);
    expect((await db.trash.list()).map((t) => `${t.kind}:${t.label}`).sort()).toEqual(['employee:Sara', 'item:Dell XPS', 'supplier:Sample Supplier']);

    await db.trash.restore('employee', 'e-1');
    await db.trash.restore('item', 'i-4');
    expect((await db.employees.get('e-1'))?.name).toBe('Sara');
    expect((await db.items.list('co-2')).map((it) => it.id)).toContain('i-4');
    await expect(db.trash.restore('item', 'i-4')).rejects.toThrow(/no longer in the Trash/);

    await give('e-1', ['i-2'], '2026-12-03');
    await expect(db.items.remove('i-2')).rejects.toThrow(/cannot be deleted/);
    await db.trash.purge();
    expect((await db.trash.list()).map((t) => t.kind)).toEqual(['supplier']);
  });

  it('gives each role only what it may read, and lets only IT change anything', async () => {
    await give('e-1', ['i-1'], '2026-12-01');
    const read = async () => ({ employees: (await db.employees.list('co-1')).length, items: (await db.items.list('co-1')).length, documents: (await db.custody.list('co-1')).length, activity: (await db.activity.list(filter, { limit: 5 })).entries.length });
    expect(await read()).toMatchObject({ employees: 2, items: 3, documents: 1 });
    await db.auth.setDemoRole!('viewer');
    expect(await read()).toEqual({ employees: 2, items: 3, documents: 1, activity: 0 });
    await db.auth.setDemoRole!('procurement_manager');
    expect(await read()).toEqual({ employees: 0, items: 2, documents: 0, activity: 0 });
    expect([(await db.items.get('i-2'))?.id, await db.items.get('i-1')]).toEqual(['i-2', null]);
    await db.auth.setDemoRole!('procurement');
    expect(await read()).toEqual({ employees: 0, items: 0, documents: 0, activity: 0 });
    expect(await db.items.get('i-2')).toBeNull();
    await expect(db.custody.takeBack([{ itemId: 'i-1', condition: 'used' }], '2026-12-02')).rejects.toThrow(/cannot do this/);
    await expect(db.trash.list()).rejects.toThrow(/cannot do this/);
  });

  it('keeps the name, position and role of users editable, and resets a password to a new default one', async () => {
    await db.users.create({ email: 'new.user@example.com', password: 'Default-123', displayName: 'New User', position: 'Buyer', role: 'procurement' });
    const [user] = await db.users.list();
    expect(user).toMatchObject({ displayName: 'New User', position: 'Buyer', role: 'procurement', isOwner: false });
    await db.users.update(user!.id, { displayName: 'Renamed', position: 'Senior Buyer', role: 'procurement_manager' });
    expect((await db.users.list())[0]).toMatchObject({ displayName: 'Renamed', position: 'Senior Buyer', role: 'procurement_manager' });
    await expect(db.users.resetPassword(user!.id, 'short')).rejects.toThrow(/at least 8 characters/);
    await db.users.resetPassword(user!.id, 'Fresh-789');
  });

  it('shows an import as one entry that holds its lines', async () => {
    const batch = await db.imports.begin();
    await db.imports.employees([{ companyId: 'co-1', input: { employeeNumber: 'ZZE0100', name: 'Imported', email: '', phone: '', nationalId: '', department: '', position: '', managerName: '', joinedOn: null } }]);
    await db.imports.stockItem({ companyId: 'co-1', supplier: null, input: input('Imported laptop', 'IMP1'), ordinal: 1 });
    await db.imports.finish(batch);
    await db.items.update('i-1', { notes: 'After the import' });
    const list = (await db.activity.list(filter, { limit: 20 })).entries;
    expect(list.map((e) => e.action)).toEqual(['updated', 'imported']);
    expect(list[1]).toMatchObject({ id: batch, details: { employees: 1, items: 1, documents: 0 } });
    const lines = (await db.activity.list({ ...filter, batchId: batch }, { limit: 20 })).entries;
    expect(lines.map((e) => `${e.action}:${e.entityType}`).sort()).toEqual(['created:employee', 'created:item']);
    const itemLine = lines.find((e) => e.entityType === 'item');
    expect((await db.activity.list({ ...filter, entityId: itemLine?.entityId ?? '' }, { limit: 5 })).entries).toHaveLength(1);
    await db.imports.finish(await db.imports.begin());
    expect((await db.activity.list(filter, { limit: 20 })).entries.filter((e) => e.action === 'imported')).toHaveLength(1);
  });
});
