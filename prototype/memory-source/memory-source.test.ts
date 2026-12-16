import { describe, expect, it, beforeEach } from 'vitest';
import type { DataSource } from '@/data/source';
import type { Company, Employee, Item, ManagedUser } from '@/data/types';
import { createMemorySource } from './index';
import { generatePendingLegacy, zipFiles, type GenerateOne } from '@/features/custody/bulk-legacy';
import { employeeRows, stockRows, type CompanyData } from '@/features/reports/rows';
import { heldWithoutDocument } from '@/lib/derive';

const company = (id: string, name: string): Company => ({ id, name, code: name.toUpperCase(), color: '#666666', sortOrder: 1, logoPath: null, legalName: '' });
const ts = '2027-01-01T00:00:00.000Z';
const employee = (id: string, name: string, companyId = 'co-1'): Employee => ({
  id, companyId, name, employeeNumber: '', email: '', phone: '', nationalId: '', department: '', position: '', managerName: '', managerNumber: '', positionAr: '', departmentNumber: '', job: '', status: 'active',
  joinedOn: null, leftOn: null, hrInactive: false, hrInactiveOn: null, createdAt: ts, updatedAt: ts,
});
const item = (id: string, name: string, serial: string | null, companyId = 'co-1'): Item => ({
  id, companyId, supplierId: null, kind: 'device', category: '', name, brand: '', model: '', serial, specs: '', condition: 'used', rating: '', color: '',
  status: 'in_stock', source: 'manual', notes: '', createdAt: ts, updatedAt: ts,
});
const year = 2027;
const signed = new File(['x'], 'signed.pdf', { type: 'application/pdf' });

function seed(more: Item[] = [], users: ManagedUser[] = []): DataSource {
  return createMemorySource({
    companies: [company('co-1', 'Nukhbawi'), company('co-2', 'Lamsa')],
    employees: [employee('e-1', 'Sara'), employee('e-2', 'Omar'), employee('e-3', 'Hana', 'co-2')],
    items: [item('i-1', 'MacBook Pro 14', 'C02XK1R2JGH5'), item('i-2', 'Magic Mouse', 'MM2X7Q4R9'), item('i-3', 'iPhone 15', null), item('i-4', 'Dell XPS', 'DX13', 'co-2'), ...more],
    assignments: [], custodyForms: [], custodyItems: [], activity: [], users,
    maintenanceCompanies: [{ id: 'mco-1', nameEn: 'Fix Corner', nameAr: '', mobile: '', email: '' }],
  });
}

const status = async (db: DataSource, id: string) => (await db.items.get(id))?.status;
const ack = (db: DataSource, employeeId: string, itemIds: string[]) =>
  db.custody.create({ employeeId, items: itemIds.map((itemId) => ({ itemId, condition: 'used' })), issuedOn: '2027-03-10', notes: '' });

describe('memory data source: custody lifecycle', () => {
  let db: DataSource;
  beforeEach(async () => {
    db = seed();
    await db.auth.signIn('admin@example.com', 'secret12');
  });

  it('puts items on hold with an acknowledgement and assigns them with the signed copy, logging every transition', async () => {
    const form = await ack(db, 'e-1', ['i-1', 'i-2']);
    expect(form).toMatchObject({ number: `NUKHBAWI-${year}-0001`, kind: 'acknowledgement', employeeName: 'Sara' });
    expect(await status(db, 'i-1')).toBe('on_hold');
    await expect(ack(db, 'e-2', ['i-1'])).rejects.toThrow(/Not in stock/);
    await db.custody.uploadSigned(form.id, signed, '2027-03-12');
    expect(await status(db, 'i-1')).toBe('assigned');
    const moves = (await db.activity.list(emptyFilter(), { limit: 50 })).entries.filter((e) => e.action === 'state_changed');
    expect(moves.map((e) => [e.changes?.status?.from, e.changes?.status?.to, e.details?.document])).toEqual([
      ['on_hold', 'assigned', `NUKHBAWI-${year}-0001`], ['on_hold', 'assigned', `NUKHBAWI-${year}-0001`],
      ['in_stock', 'on_hold', `NUKHBAWI-${year}-0001`], ['in_stock', 'on_hold', `NUKHBAWI-${year}-0001`],
    ]);
  });

  it('cancels a pending acknowledgement and frees its items; a signed one is undone first', async () => {
    const form = await ack(db, 'e-1', ['i-1']);
    await db.custody.cancel(form.id);
    expect(await status(db, 'i-1')).toBe('in_stock');
    expect((await db.custody.get(form.id))?.status).toBe('void');
    const again = await ack(db, 'e-1', ['i-1']);
    await db.custody.uploadSigned(again.id, signed, '2027-03-12');
    expect(await status(db, 'i-1')).toBe('assigned');
    await db.custody.cancel(again.id);
    expect(await status(db, 'i-1')).toBe('in_stock');
    expect(await db.custody.get(again.id)).toMatchObject({ status: 'void', number: again.number });
  });

  it('returns items through a signed return, with its own number series, and closes the acknowledgement line', async () => {
    const form = await ack(db, 'e-1', ['i-1', 'i-2']);
    await db.custody.uploadSigned(form.id, signed, '2027-03-12');
    const ret = await db.custody.createReturn({ employeeId: 'e-1', itemIds: ['i-1'], issuedOn: '2027-04-01', notes: '' });
    expect(ret.number).toBe(`NUKHBAWI-RT-${year}-0001`);
    expect(await status(db, 'i-1')).toBe('pending_return');
    await expect(db.custody.createReturn({ employeeId: 'e-1', itemIds: ['i-1'], issuedOn: '2027-04-01', notes: '' })).rejects.toThrow(/Only items assigned/);
    await db.custody.cancel(ret.id);
    expect(await status(db, 'i-1')).toBe('assigned');
    const ret2 = await db.custody.createReturn({ employeeId: 'e-1', itemIds: ['i-1'], issuedOn: '2027-04-02', notes: '' });
    await db.custody.uploadSigned(ret2.id, signed, '2027-04-03');
    expect(await status(db, 'i-1')).toBe('in_stock');
    expect(await status(db, 'i-2')).toBe('assigned');
    const lines = await db.custody.listItems('co-1');
    expect(lines.find((l) => l.custodyFormId === form.id && l.itemId === 'i-1')).toMatchObject({ lineStatus: 'released', releasedOn: '2027-04-03', releasedByFormId: ret2.id });
    expect(lines.find((l) => l.custodyFormId === form.id && l.itemId === 'i-2')?.lineStatus).toBe('live');
    expect((await db.assignments.list('co-1')).find((a) => a.itemId === 'i-1' && a.returnedOn)?.returnReason).toBe('manual');
  });

  it('refuses a clearance while anything is pending, and marks the employee as left with the signed clearance', async () => {
    const form = await ack(db, 'e-1', ['i-1', 'i-2']);
    await expect(db.custody.createClearance({ employeeId: 'e-1', issuedOn: '2027-05-01', notes: '' })).rejects.toThrow(/awaiting its signed copy/);
    await db.custody.uploadSigned(form.id, signed, '2027-03-12');
    const cl = await db.custody.createClearance({ employeeId: 'e-1', issuedOn: '2027-05-01', notes: '' });
    expect(cl.number).toBe(`NUKHBAWI-CL-${year}-0001`);
    expect((await db.custody.listItems('co-1')).filter((l) => l.custodyFormId === cl.id)).toHaveLength(2);
    await db.custody.uploadSigned(cl.id, signed, '2027-05-03');
    expect(await db.employees.get('e-1')).toMatchObject({ status: 'left', leftOn: '2027-05-03' });
    expect((await db.items.list('co-1')).filter((i) => i.status !== 'in_stock')).toHaveLength(0);
    expect((await db.assignments.list('co-1')).every((a) => a.returnReason === 'clearance')).toBe(true);
  });

  it('transfers between employees with one acknowledgement and no return form', async () => {
    const form = await ack(db, 'e-1', ['i-1']);
    await db.custody.uploadSigned(form.id, signed, '2027-03-12');
    const acknowledgement = await db.custody.createTransfer({ itemIds: ['i-1'], toEmployeeId: 'e-2', issuedOn: '2027-06-01', notes: '' });
    expect(acknowledgement).toMatchObject({ employeeId: 'e-2', linkedFormId: null });
    expect((await db.custody.list('co-1')).some((f) => f.kind === 'return')).toBe(false);
    expect(await status(db, 'i-1')).toBe('on_hold');
    expect((await db.assignments.list('co-1')).find((a) => a.returnedOn === null)).toMatchObject({ employeeId: 'e-2', custodyFormId: acknowledgement.id });
    await db.custody.uploadSigned(acknowledgement.id, signed, '2027-06-03');
    expect(await status(db, 'i-1')).toBe('assigned');
  });

  it('sends the item to stock when the acknowledgement of a transfer is cancelled', async () => {
    const form = await ack(db, 'e-1', ['i-1']);
    await db.custody.uploadSigned(form.id, signed, '2027-03-12');
    const acknowledgement = await db.custody.createTransfer({ itemIds: ['i-1'], toEmployeeId: 'e-2', issuedOn: '2027-06-01', notes: '' });
    await db.custody.cancel(acknowledgement.id);
    expect(await status(db, 'i-1')).toBe('in_stock');
  });

  it('moves an employee and their assigned items to another company with one signed acknowledgement', async () => {
    const form = await ack(db, 'e-1', ['i-1', 'i-2']);
    await db.custody.uploadSigned(form.id, signed, '2027-03-12');
    const move = await db.custody.createCompanyTransfer({ employeeId: 'e-1', toCompanyId: 'co-2', issuedOn: '2027-07-01', notes: '' });
    expect(move).toMatchObject({ companyId: 'co-2', fromCompanyId: 'co-1', number: `LAMSA-${year}-0001` });
    expect(await status(db, 'i-1')).toBe('assigned');
    await expect(db.custody.createReturn({ employeeId: 'e-1', itemIds: ['i-1'], issuedOn: '2027-07-02', notes: '' })).rejects.toThrow(/company transfer is pending/);
    expect((await db.custody.listForEmployee('e-1')).map((f) => f.id)).toContain(move.id);
    await db.custody.uploadSigned(move.id, signed, '2027-07-05');
    expect((await db.employees.get('e-1'))?.companyId).toBe('co-2');
    expect((await db.items.list('co-2')).map((i) => i.id).sort()).toEqual(['i-1', 'i-2', 'i-4']);
    expect((await db.custody.get(form.id))?.supersededByFormId).toBe(move.id);
    expect((await db.custody.listItems('co-2')).filter((l) => l.custodyFormId === move.id).every((l) => l.lineStatus === 'live')).toBe(true);
  });

  it('lets an administrator delete an employee with everything they hold; documents keep the name', async () => {
    const form = await ack(db, 'e-1', ['i-1']);
    await db.custody.uploadSigned(form.id, signed, '2027-03-12');
    const ret = await db.custody.createReturn({ employeeId: 'e-1', itemIds: ['i-1'], issuedOn: '2027-04-01', notes: '' });
    await db.employees.remove('e-1');
    expect(await db.employees.get('e-1')).toBeNull();
    expect(await status(db, 'i-1')).toBe('in_stock');
    expect(await db.custody.get(form.id)).toMatchObject({ employeeName: 'Sara', status: 'signed' });
    expect((await db.custody.get(ret.id))?.status).toBe('void');
    const entries = (await db.activity.list(emptyFilter(), { limit: 50 })).entries;
    expect(entries.some((e) => e.action === 'trashed' && e.entityType === 'employee')).toBe(true);
    expect(entries.find((e) => e.action === 'state_changed')?.details).toMatchObject({ admin_delete: true, employee: 'Sara' });
  });

  it('guards the states: no delete or retire while linked, and plain deletes only for free employees', async () => {
    const form = await ack(db, 'e-1', ['i-1']);
    await expect(db.items.remove('i-1')).rejects.toThrow(/cannot be deleted/);
    await expect(db.items.setRetired('i-1', true)).rejects.toThrow(/Only items in stock/);
    await db.custody.cancel(form.id);
    await db.items.setRetired('i-1', true);
    expect(await status(db, 'i-1')).toBe('retired');
    await db.employees.remove('e-1');
    expect(await db.employees.get('e-1')).toBeNull();
  });

  it('commits an intake: links by serial, creates missing devices, assigns straight away when signed', async () => {
    const file = new File(['x'], 'acknowledgement.pdf', { type: 'application/pdf' });
    const form = await db.custody.intake({
      employeeId: 'e-2', issuedOn: '2027-05-01', signed: true, file, needsReview: false, notes: '',
      intake: { fileName: 'acknowledgement.pdf', fileType: 'application/pdf', method: 'text', serialsFound: ['C02XK1R2JGH5', 'ZZ9'], fields: {}, textLength: 10 },
      lines: [
        { action: 'link', itemId: 'i-1', linkSource: 'auto_serial' },
        { action: 'create', newItem: { kind: 'device', category: '', name: 'Dell Latitude', brand: 'Dell', model: '', serial: 'ZZ9', specs: '', condition: 'used', rating: '', color: '', notes: '' } },
        { action: 'skip' },
      ],
    });
    expect(form.status).toBe('signed');
    expect(form.number).toBe(`NUKHBAWI-${year}-0001`);
    const items = await db.items.list('co-1');
    expect(items.find((i) => i.serial === 'ZZ9')).toMatchObject({ source: 'intake', status: 'assigned' });
    expect(await status(db, 'i-1')).toBe('assigned');
    expect((await db.custody.listItems('co-1')).map((c) => c.linkSource).sort()).toEqual(['auto_created', 'auto_serial']);
    const actions = (await db.activity.list(emptyFilter(), { limit: 50 })).entries.filter((e) => e.source === 'system').map((e) => e.action);
    expect(actions).toContain('auto_created');
    expect(actions).toContain('auto_linked');
  });

  it('keeps employee numbers unique within a company', async () => {
    const blank = { email: '', phone: '', nationalId: '', department: '', position: '', managerName: '', joinedOn: null };
    await db.employees.create('co-1', { name: 'Reem', employeeNumber: 'LS-0140', ...blank });
    await expect(db.employees.create('co-1', { name: 'Copy', employeeNumber: 'LS-0140', ...blank })).rejects.toThrow(/already belongs to Reem/);
    await expect(db.employees.create('co-2', { name: 'Other company', employeeNumber: 'LS-0140', ...blank })).resolves.toMatchObject({ employeeNumber: 'LS-0140' });
  });

  it('updates company branding and validates the code', async () => {
    const updated = await db.companies.update('co-1', { code: 'pv', legalName: 'Nukhbawi Co.' });
    expect(updated).toMatchObject({ code: 'PV', legalName: 'Nukhbawi Co.' });
    await expect(db.companies.update('co-1', { code: 'LAMSA' })).rejects.toThrow(/already used/);
    await expect(db.companies.update('co-1', { code: 'x' })).rejects.toThrow(/2 to 10/);
  });

  it('blocks writes for viewers', async () => {
    await db.auth.setDemoRole!('viewer');
    await expect(db.items.create('co-1', { kind: 'device', category: '', name: 'X', brand: '', model: '', serial: null, specs: '', condition: 'used', rating: '', color: '', notes: '' }))
      .rejects.toThrow(/cannot do this/);
    await expect(db.employees.remove('e-1')).rejects.toThrow(/cannot do this/);
  });

  it('rejects a serial another item has, in any company, naming the item and where it is', async () => {
    const copy = (serial: string) => ({ kind: 'device' as const, category: '', name: 'Copy', brand: '', model: '', serial, specs: '', condition: 'used' as const, rating: '', color: '', notes: '' });
    await expect(db.items.create('co-1', copy('c02-xk1r2jgh5'))).rejects.toThrow('Serial number c02-xk1r2jgh5 already belongs to MacBook Pro 14 in Nukhbawi.');
    await expect(db.items.create('co-2', copy('C02XK1R2JGH5'))).rejects.toThrow(/already belongs to MacBook Pro 14 in Nukhbawi/);
    await expect(db.items.update('i-4', { serial: 'mm2x7q4r9' })).rejects.toThrow(/already belongs to Magic Mouse in Nukhbawi/);
    expect((await db.items.update('i-4', { serial: 'dx-13' })).serial).toBe('dx-13');
    await db.items.remove('i-2');
    await expect(db.items.create('co-2', copy('MM2X7Q4R9'))).rejects.toThrow(/Magic Mouse in Nukhbawi \(deleted: it is in Settings, Recovery\)/);
  });
});

function emptyFilter() {
  return { companyId: null, search: '', source: '' as const, action: '', entityType: '', entityId: '', employeeId: '', actorId: '', from: '', to: '' };
}

describe('memory data source: legacy acknowledgement, rating and import', () => {
  let db: DataSource;
  beforeEach(async () => {
    db = seed();
    await db.auth.signIn('admin@example.com', 'secret12');
  });

  const laptop = (serial: string | null, model = 'MacBook Air 13" M3') => ({ kind: 'device' as const, category: '', name: 'Laptop', brand: 'Apple', model, serial, specs: '', condition: 'used' as const, rating: 'Good', color: 'Silver', notes: '' });
  const pdf = new Blob(['%PDF'], { type: 'application/pdf' });
  const newEmployee = { companyId: 'co-1', input: { employeeNumber: 'P-9', name: 'Dalia', email: '', phone: '', nationalId: '', department: '', position: '', managerName: '', joinedOn: null } };

  it('gives an acknowledgement dated before 2027 the old form and no number, with the usual lifecycle', async () => {
    const form = await db.custody.create({ employeeId: 'e-1', items: [{ itemId: 'i-1', condition: 'used' }], issuedOn: '2023-06-01', notes: '' });
    expect(form).toMatchObject({ kind: 'legacy', number: 'N/A' });
    expect(await status(db, 'i-1')).toBe('on_hold');
    await db.custody.uploadSigned(form.id, signed, '2023-06-02');
    expect(await db.custody.get(form.id)).toMatchObject({ status: 'signed', number: 'N/A' });
    expect(await status(db, 'i-1')).toBe('assigned');
    const next = await db.custody.create({ employeeId: 'e-2', items: [{ itemId: 'i-2', condition: 'used' }], issuedOn: '2023-07-01', notes: '' });
    expect(next.number).toBe('N/A');
    expect(await status(db, 'i-2')).toBe('on_hold');
    await db.custody.cancel(next.id);
    expect(await status(db, 'i-2')).toBe('in_stock');
    const six = Array.from({ length: 6 }, () => ({ itemId: 'i-2', condition: 'used' as const }));
    await expect(db.custody.create({ employeeId: 'e-2', items: six, issuedOn: '2023-07-01', notes: '' })).rejects.toThrow(/at most five/);
  });

  it('keeps a stock item without a company off documents until it is given one', async () => {
    await db.imports.stockItem({ companyId: null, supplier: null, input: laptop('NOCO1'), ordinal: 1 });
    const [orphan] = await db.items.listWithoutCompany();
    expect(orphan).toMatchObject({ companyId: null, status: 'in_stock', rating: 'Good', color: 'Silver' });
    await expect(ack(db, 'e-1', [orphan!.id])).rejects.toThrow(/Not in stock, or without a company/);
    await db.items.setCompany(orphan!.id, 'co-1');
    await expect(db.items.setCompany(orphan!.id, 'co-2')).rejects.toThrow(/already belongs/);
    expect((await ack(db, 'e-1', [orphan!.id])).kind).toBe('acknowledgement');
  });

  it('imports employees by company and number, and reports what changed on a second run', async () => {
    const row = (name: string) => ({ companyId: 'co-1', input: { ...newEmployee.input, name, phone: '+966500000009', department: 'Design', position: 'Designer', positionAr: 'مصمم', departmentNumber: '4010', job: 'Designer', joinedOn: '2024-01-15' } });
    expect(await db.imports.employees([row('Dalia')])).toEqual({ created: 1, updated: 0, unchanged: 0 });
    expect(await db.imports.employees([row('Dalia')])).toEqual({ created: 0, updated: 0, unchanged: 1 });
    expect(await db.imports.employees([row('Sarah Al-Zahrani')])).toEqual({ created: 0, updated: 1, unchanged: 0 });
    expect((await db.employees.list('co-1')).find((e) => e.employeeNumber === 'P-9')).toMatchObject({ name: 'Sarah Al-Zahrani', phone: '+966500000009', positionAr: 'مصمم', departmentNumber: '4010', job: 'Designer' });
  });

  it('imports a signed legacy document once: a second run adds nothing, a continued run adds only what was missing', async () => {
    await db.imports.employees([newEmployee]);
    const document = (items: Array<{ serial: string | null; ordinal: number }>) => ({
      companyId: 'co-1', employeeNumber: 'P-9', issuedOn: '2024-05-12', signed: true, sourceFile: 'Nukhbawi - Dalia - 2024-05-12.pdf', file: pdf,
      items: items.map((i) => ({ input: laptop(i.serial), ackCondition: 'used' as const, ordinal: i.ordinal })),
    });
    const two = [{ serial: 'IMP1', ordinal: 1 }, { serial: null, ordinal: 1 }];
    const first = await db.imports.legacyDocument(document(two));
    expect(first).toMatchObject({ number: 'N/A', formCreated: true, itemsCreated: 2, itemsLinked: 2, itemsExisting: 0 });
    expect(await db.custody.get(first.formId)).toMatchObject({ kind: 'legacy', status: 'signed', origin: 'uploaded', signedOn: '2024-05-12', sourceFile: 'Nukhbawi - Dalia - 2024-05-12.pdf' });
    expect((await db.items.list('co-1')).filter((i) => i.source === 'import').map((i) => i.status)).toEqual(['assigned', 'assigned']);

    expect(await db.imports.legacyDocument(document(two))).toMatchObject({ formId: first.formId, formCreated: false, itemsCreated: 0, itemsLinked: 0, itemsExisting: 2 });
    const more = await db.imports.legacyDocument(document([...two, { serial: null, ordinal: 2 }, { serial: 'IMP2', ordinal: 1 }]));
    expect(more).toMatchObject({ formCreated: false, itemsCreated: 2, itemsLinked: 2, itemsExisting: 2 });
    expect((await db.custody.list('co-1')).filter((f) => f.kind === 'legacy')).toHaveLength(1);
  });

  it('imports unsigned legacy forms per employee and date with their items assigned at once, and stock items only once', async () => {
    await db.imports.employees([newEmployee]);
    const pending = { companyId: 'co-1', employeeNumber: 'P-9', issuedOn: '2024-09-20', signed: false, sourceFile: null, file: null, items: [{ input: laptop('HOLD1'), ackCondition: 'used' as const, ordinal: 1 }] };
    const first = await db.imports.legacyDocument(pending);
    expect(first).toMatchObject({ number: 'N/A', formCreated: true, itemsLinked: 1 });
    expect((await db.custody.get(first.formId))?.status).toBe('draft');
    expect((await db.items.findBySerialKeys(['HOLD1']))[0]?.status).toBe('assigned');
    expect(await db.imports.legacyDocument(pending)).toMatchObject({ formId: first.formId, formCreated: false, itemsExisting: 1 });

    expect(await db.imports.stockItem({ companyId: 'co-1', supplier: null, input: laptop('STOCK1'), ordinal: 1 })).toEqual({ created: true });
    expect(await db.imports.stockItem({ companyId: 'co-1', supplier: null, input: laptop('STOCK1'), ordinal: 1 })).toEqual({ created: false });
    const clash = await db.imports.legacyDocument({ ...pending, issuedOn: '2024-10-01' });
    expect(clash.skipped).toEqual([{ item: 'Laptop (HOLD1)', reason: 'the item is already assigned' }]);
  });
});

describe('memory data source: core flows', () => {
  let db: DataSource;
  beforeEach(async () => {
    db = seed();
    await db.auth.signIn('admin@example.com', 'secret12');
  });
  const companyData = async (id: string, name: string): Promise<CompanyData> => ({
    company: company(id, name), employees: await db.employees.list(id), items: await db.items.list(id), incoming: await db.items.listIncoming(id), assignments: await db.assignments.list(id), forms: await db.custody.list(id), lines: await db.custody.listItems(id),
  });

  it('numbers documents from 2027 in the year of their own date, and gives none to one dated before', async () => {
    const next = await db.custody.create({ employeeId: 'e-1', items: [{ itemId: 'i-1', condition: 'used' }], issuedOn: '2027-01-01', notes: '' });
    expect(next.number).toBe('NUKHBAWI-2027-0001');
    const old = await db.custody.create({ employeeId: 'e-2', items: [{ itemId: 'i-2', condition: 'used' }], issuedOn: '2025-12-31', notes: '' });
    expect(old).toMatchObject({ kind: 'legacy', number: 'N/A' });
    await db.custody.uploadSigned(next.id, signed, '2027-01-02');
    await db.custody.uploadSigned(old.id, signed, '2027-01-05');
    const again = await db.custody.create({ employeeId: 'e-1', items: [{ itemId: 'i-3', condition: 'new' }], issuedOn: '2027-06-30', notes: '' });
    expect(again.number).toBe('NUKHBAWI-2027-0002');
    await db.custody.uploadSigned(again.id, signed, '2027-07-01');
    expect((await db.custody.createReturn({ employeeId: 'e-2', itemIds: ['i-2'], issuedOn: '2028-02-01', notes: '' })).number).toBe('NUKHBAWI-RT-2028-0001');
    expect((await db.custody.createClearance({ employeeId: 'e-1', issuedOn: '2029-03-01', notes: '' })).number).toBe('NUKHBAWI-CL-2029-0001');
  });

  it('refuses a signed copy dated before the document', async () => {
    const form = await ack(db, 'e-1', ['i-1']);
    await expect(db.custody.uploadSigned(form.id, signed, '2027-03-09')).rejects.toThrow(/cannot be earlier than the issue date/);
    expect(await status(db, 'i-1')).toBe('on_hold');
    expect((await db.custody.uploadSigned(form.id, signed, '2027-03-10')).status).toBe('signed');
  });

  it('logs an item that follows its holder to another company as a company move', async () => {
    await db.custody.uploadSigned((await ack(db, 'e-1', ['i-1'])).id, signed, '2027-03-12');
    const move = await db.custody.createCompanyTransfer({ employeeId: 'e-1', toCompanyId: 'co-2', issuedOn: '2027-04-01', notes: '' });
    expect(move.number).toBe('LAMSA-2027-0001');
    await db.custody.uploadSigned(move.id, signed, '2027-04-02');
    const entries = (await db.activity.list(emptyFilter(), { limit: 50 })).entries;
    expect(entries.find((e) => e.action === 'company_moved')).toMatchObject({ companyId: 'co-2', details: { employee: 'Sara', document: 'LAMSA-2027-0001', from_company: 'Nukhbawi', to_company: 'Lamsa' } });
    expect(entries.some((e) => e.action === 'state_changed' && e.changes?.status?.from === 'assigned' && e.changes?.status?.to === 'assigned')).toBe(false);
    expect(await db.items.get('i-1')).toMatchObject({ companyId: 'co-2', status: 'assigned' });
  });

  it('generates every legacy acknowledgement that awaits its signature and reports the ones that fail', async () => {
    const first = await db.custody.create({ employeeId: 'e-1', items: [{ itemId: 'i-1', condition: 'used' }], issuedOn: '2024-05-01', notes: '' });
    const second = await db.custody.create({ employeeId: 'e-2', items: [{ itemId: 'i-2', condition: 'used' }], issuedOn: '2024-06-01', notes: '' });
    await db.custody.create({ employeeId: 'e-3', items: [{ itemId: 'i-4', condition: 'new' }], issuedOn: '2027-01-01', notes: '' });
    const generate: GenerateOne = async (form, employee, lines) => {
      if (form.id === second.id) throw new Error('The template could not be loaded');
      const blob = new Blob([`${employee.name}: ${lines.map((l) => l.item.name).join()}`], { type: 'application/pdf' });
      await db.custody.saveGenerated(form.id, blob);
      return { name: `${employee.name}.pdf`, blob };
    };
    const seen: string[] = [];
    const result = await generatePendingLegacy(['co-1', 'co-2'], db, generate, (p) => seen.push(`${p.done}/${p.total}`));
    expect(result.files.map((f) => f.name)).toEqual(['Sara.pdf']);
    expect(result.failures).toEqual([{ document: 'Omar, 2024-06-01', reason: 'The template could not be loaded' }]);
    expect(seen).toEqual(['0/2', '1/2', '2/2']);
    expect((await db.custody.get(first.id))?.status).toBe('generated');
    expect((await db.custody.get(second.id))?.status).toBe('draft');
    expect((await zipFiles(result.files)).size).toBeGreaterThan(0);
  });

  it('builds the stock report and the employees report', async () => {
    await db.items.update('i-1', { category: 'Laptop', model: 'MacBook Pro 14" M3' });
    await db.custody.uploadSigned((await ack(db, 'e-1', ['i-1'])).id, signed, '2027-03-12');
    await db.imports.stockItem({ companyId: null, supplier: null, input: { kind: 'accessory', category: 'Mouse', name: 'Magic Mouse', brand: 'Apple', model: 'Magic Mouse', serial: null, specs: '', condition: 'new', rating: '', color: '', notes: 'Spare' }, ordinal: 1 });
    const data = [await companyData('co-1', 'Nukhbawi'), await companyData('co-2', 'Lamsa')];

    const stock = stockRows(data, await db.items.listUnpaid(), await db.items.listWithoutCompany(), await db.suppliers.list());
    expect(stock.map((r) => [r.company, r.name])).toEqual([['Nukhbawi', 'Magic Mouse'], ['Nukhbawi', 'iPhone 15'], ['Lamsa', 'Dell XPS'], ['No company', 'Magic Mouse']]);
    expect(stock.at(-1)).toMatchObject({ kind: 'Accessory', type: 'Mouse', condition: 'Used', supplier: '', notes: 'Spare' });

    const people = employeeRows(data);
    expect(people.map((r) => [r.company, r.name, r.item])).toEqual([['Nukhbawi', 'Omar', ''], ['Nukhbawi', 'Sara', 'MacBook Pro 14'], ['Lamsa', 'Hana', '']]);
    expect(people[1]).toMatchObject({ type: 'Laptop', model: 'MacBook Pro 14" M3', serial: 'C02XK1R2JGH5', state: 'Assigned', since: '10 Mar 2027', document: `NUKHBAWI-${year}-0001` });
  });
});

describe('memory data source: items held with no acknowledgement', () => {
  let db: DataSource;
  beforeEach(async () => {
    db = seed();
    await db.auth.signIn('admin@example.com', 'secret12');
    await db.employees.update('e-1', { employeeNumber: 'P-1' });
    await db.employees.update('e-2', { employeeNumber: 'P-2' });
  });
  const monitor = (serial: string | null) => ({ kind: 'accessory' as const, category: 'Monitor', name: 'LG 27UP850', brand: 'LG', model: 'LG 27UP850', serial, specs: '', condition: 'used' as const, rating: '', color: '', notes: '' });
  const row = (serial: string | null, ordinal = 1) => ({ companyId: 'co-1', employeeNumber: 'P-1', assignedOn: '2023-09-12', input: monitor(serial), ordinal });
  const heldBySara = async () => (await db.assignments.list('co-1')).filter((a) => a.employeeId === 'e-1' && a.returnedOn === null);

  it('assigns the item from the row date with no document, once', async () => {
    expect(await db.imports.assignedItem(row('AUD1'))).toEqual({ created: true, reason: null });
    const [item] = await db.items.findBySerialKeys(['AUD1']);
    expect(item).toMatchObject({ status: 'assigned', companyId: 'co-1', source: 'import' });
    expect(await heldBySara()).toMatchObject([{ itemId: item!.id, assignedOn: '2023-09-12', custodyFormId: null }]);
    expect(heldWithoutDocument(await db.assignments.list('co-1'))).toEqual(new Set([item!.id]));
    expect((await db.custody.list('co-1'))).toHaveLength(0);
    expect(await db.imports.assignedItem(row('AUD1'))).toEqual({ created: false, reason: null });
    expect(await db.imports.assignedItem(row(null, 1))).toEqual({ created: true, reason: null });
    expect(await db.imports.assignedItem(row(null, 1))).toEqual({ created: false, reason: null });
    expect(await db.imports.assignedItem(row(null, 2))).toEqual({ created: true, reason: null });
    expect(await heldBySara()).toHaveLength(3);
    await expect(db.imports.assignedItem({ ...row('AUD2'), employeeNumber: 'P-404' })).rejects.toThrow(/was not found/);
  });

  it('leaves an item that already exists as it is', async () => {
    expect(await db.imports.assignedItem(row('MM2X7Q4R9'))).toEqual({ created: false, reason: 'the item already exists and is in stock' });
    expect(await status(db, 'i-2')).toBe('in_stock');
    expect(await db.imports.assignedItem(row('DX13'))).toEqual({ created: false, reason: 'the serial already exists in another company' });
  });

  it('behaves like any assigned item afterwards: it blocks leaving, returns through a signed return, and is not re-assigned by a later import', async () => {
    await db.imports.assignedItem(row('AUD1'));
    const [item] = await db.items.findBySerialKeys(['AUD1']);
    const back = await db.custody.createReturn({ employeeId: 'e-1', itemIds: [item!.id], issuedOn: '2027-05-01', notes: '' });
    expect(await status(db, item!.id)).toBe('pending_return');
    await db.custody.uploadSigned(back.id, signed, '2027-05-02');
    expect(await status(db, item!.id)).toBe('in_stock');
    expect(await heldBySara()).toHaveLength(0);
    expect(await db.imports.assignedItem(row('AUD1'))).toEqual({ created: false, reason: null });
    expect(await status(db, item!.id)).toBe('in_stock');
  });

  it('moves to a colleague and to another company through the usual documents, and shows in the employees report', async () => {
    await db.imports.assignedItem(row('AUD1'));
    await db.imports.assignedItem(row('AUD2'));
    const [first, second] = await db.items.findBySerialKeys(['AUD1', 'AUD2']);
    const report = employeeRows([{ company: company('co-1', 'Nukhbawi'), employees: await db.employees.list('co-1'), items: await db.items.list('co-1'), incoming: [], assignments: await db.assignments.list('co-1'), forms: [], lines: [] }]);
    expect(report.filter((r) => r.name === 'Sara').map((r) => [r.state, r.document])).toEqual([['Assigned', ''], ['Assigned', '']]);

    const moved = await db.custody.createTransfer({ itemIds: [first!.id], toEmployeeId: 'e-2', issuedOn: '2027-05-01', notes: '' });
    await db.custody.uploadSigned(moved.id, signed, '2027-05-03');
    expect((await db.assignments.list('co-1')).find((a) => a.itemId === first!.id && a.returnedOn === null)).toMatchObject({ employeeId: 'e-2', custodyFormId: moved.id });

    const move = await db.custody.createCompanyTransfer({ employeeId: 'e-1', toCompanyId: 'co-2', issuedOn: '2027-06-01', notes: '' });
    await db.custody.uploadSigned(move.id, signed, '2027-06-02');
    expect(await db.items.get(second!.id)).toMatchObject({ companyId: 'co-2', status: 'assigned' });
    expect(heldWithoutDocument(await db.assignments.list('co-2')).size).toBe(0);
  });
});

describe('memory data source: the form follows the issue date', () => {
  let db: DataSource;
  beforeEach(async () => {
    db = seed();
    await db.auth.signIn('admin@example.com', 'secret12');
  });
  const stock = async (count: number): Promise<string[]> => {
    for (let n = 1; n <= count; n++) {
      await db.imports.stockItem({ companyId: 'co-1', supplier: null, input: { kind: 'accessory', category: 'Cable', name: `Cable ${n}`, brand: '', model: '', serial: `CBL${n}`, specs: '', condition: 'used', rating: '', color: '', notes: '' }, ordinal: 1 });
    }
    return (await db.items.list('co-1')).filter((it) => it.name.startsWith('Cable')).map((it) => it.id);
  };
  const create = (employeeId: string, itemIds: string[], issuedOn: string) => db.custody.create({ employeeId, items: itemIds.map((itemId) => ({ itemId, condition: 'used' })), issuedOn, notes: '' });

  it('puts an acknowledgement on the old form before 2027 and on the current form from 1 January 2027', async () => {
    expect(await create('e-1', ['i-1'], '2026-12-31')).toMatchObject({ kind: 'legacy', number: 'N/A' });
    expect(await create('e-2', ['i-2'], '2027-01-01')).toMatchObject({ kind: 'acknowledgement', number: 'NUKHBAWI-2027-0001' });
  });

  it('refuses more than five items on the old form, creating nothing, and takes them on the current form', async () => {
    const six = await stock(6);
    await expect(create('e-1', six, '2026-06-01')).rejects.toThrow(/at most five items.*would hold 6/);
    expect(await db.custody.list('co-1')).toHaveLength(0);
    expect(await status(db, six[0]!)).toBe('in_stock');
    expect((await create('e-1', six.slice(0, 5), '2026-06-01')).kind).toBe('legacy');
    expect((await create('e-2', [six[5]!, 'i-1', 'i-2', 'i-3'], '2027-06-01')).kind).toBe('acknowledgement');
  });

  it('gives the acknowledgement of an employee transfer the form of its date', async () => {
    const six = await stock(6);
    await db.custody.uploadSigned((await create('e-1', six, '2027-02-01')).id, signed, '2027-02-02');
    await expect(db.custody.createTransfer({ itemIds: six, toEmployeeId: 'e-2', issuedOn: '2026-12-01', notes: '' })).rejects.toThrow(/at most five items/);
    expect((await db.custody.list('co-1')).map((f) => f.kind)).toEqual(['acknowledgement']);
    const old = await db.custody.createTransfer({ itemIds: six.slice(0, 2), toEmployeeId: 'e-2', issuedOn: '2026-12-01', notes: '' });
    expect([old.kind, old.number]).toEqual(['legacy', 'N/A']);
    expect(await status(db, six[0]!)).toBe('on_hold');
    await db.custody.uploadSigned(old.id, signed, '2027-03-02');
    expect(await status(db, six[0]!)).toBe('assigned');
    const current = await db.custody.createTransfer({ itemIds: six.slice(2, 4), toEmployeeId: 'e-2', issuedOn: '2027-04-01', notes: '' });
    expect([current.kind, current.number]).toEqual(['acknowledgement', 'NUKHBAWI-2027-0002']);
  });

  it('gives the acknowledgement of a company transfer the form of its date, under the new company', async () => {
    const six = await stock(6);
    await db.custody.uploadSigned((await create('e-1', six, '2027-02-01')).id, signed, '2027-02-02');
    await expect(db.custody.createCompanyTransfer({ employeeId: 'e-1', toCompanyId: 'co-2', issuedOn: '2026-12-15', notes: '' })).rejects.toThrow(/at most five items.*would hold 6/);
    expect(await db.custody.list('co-2')).toHaveLength(0);
    const back = await db.custody.createReturn({ employeeId: 'e-1', itemIds: [six[5]!], issuedOn: '2027-02-10', notes: '' });
    await db.custody.uploadSigned(back.id, signed, '2027-02-11');
    const move = await db.custody.createCompanyTransfer({ employeeId: 'e-1', toCompanyId: 'co-2', issuedOn: '2026-12-15', notes: '' });
    expect(move).toMatchObject({ kind: 'legacy', number: 'N/A', companyId: 'co-2', fromCompanyId: 'co-1' });
    expect((await db.employees.get('e-1'))?.companyId).toBe('co-1');
    await db.custody.uploadSigned(move.id, signed, '2027-02-20');
    expect(await db.items.get(six[0]!)).toMatchObject({ companyId: 'co-2', status: 'assigned' });
  });

  it('leaves returns and clearances as they are', async () => {
    await db.custody.uploadSigned((await create('e-1', ['i-1', 'i-2'], '2026-03-10')).id, signed, '2026-03-12');
    expect(await db.custody.createReturn({ employeeId: 'e-1', itemIds: ['i-1'], issuedOn: '2026-04-01', notes: '' })).toMatchObject({ kind: 'return', number: 'N/A' });
  });
});

describe('memory data source: an item from another stock, Unpaid stock', () => {
  let db: DataSource;
  beforeEach(async () => {
    db = seed();
    await db.auth.signIn('admin@example.com', 'secret12');
  });
  const input = (name: string, serial: string | null) => ({ kind: 'device' as const, category: 'Laptop', name, brand: 'Apple', model: name, serial, specs: '', condition: 'used' as const, rating: '', color: '', notes: '' });
  const give = (employeeId: string, itemIds: string[], issuedOn: string) => db.custody.create({ employeeId, items: itemIds.map((itemId) => ({ itemId, condition: 'used' as const })), issuedOn, notes: '' });
  const moves = async () => (await db.activity.list(emptyFilter(), { limit: 100 })).entries.filter((e) => e.action === 'company_moved');
  const lend = async (employeeId: string, itemIds: string[], on: string, back: string) => {
    await db.custody.uploadSigned((await give(employeeId, itemIds, on)).id, signed, on);
    await db.custody.uploadSigned((await db.custody.createReturn({ employeeId, itemIds, issuedOn: back, notes: '' })).id, signed, back);
  };

  it('keeps an item of another company where it is, on hold, until the signed copy moves it to the company of the employee', async () => {
    const form = await give('e-1', ['i-4'], '2027-03-10');
    expect(form).toMatchObject({ companyId: 'co-1', number: 'NUKHBAWI-2027-0001', employeeId: 'e-1' });
    expect(await db.items.get('i-4')).toMatchObject({ companyId: 'co-2', status: 'on_hold' });
    expect((await db.items.listIncoming('co-1')).map((it) => it.id)).toEqual(['i-4']);
    expect((await db.assignments.list('co-1')).filter((a) => a.itemId === 'i-4').map((a) => a.employeeId)).toEqual(['e-1']);
    expect((await db.assignments.list('co-2')).filter((a) => a.itemId === 'i-4').map((a) => a.employeeName)).toEqual(['Sara']);
    expect((await db.custody.itemsOf(form.id)).map((it) => it.id)).toEqual(['i-4']);
    expect(await moves()).toHaveLength(0);

    await db.custody.uploadSigned(form.id, signed, '2027-03-12');
    expect(await db.items.get('i-4')).toMatchObject({ companyId: 'co-1', status: 'assigned', condition: 'used' });
    expect(await db.items.listIncoming('co-1')).toEqual([]);
    expect(await moves()).toMatchObject([{ entityId: 'i-4', employeeId: 'e-1', companyId: 'co-1', details: { employee: 'Sara', document: 'NUKHBAWI-2027-0001', from_company: 'Lamsa', to_company: 'Nukhbawi', reason: 'acknowledgement' } }]);
  });

  it('puts the item back in stock in its own company when the acknowledgement is cancelled', async () => {
    const form = await give('e-1', ['i-1', 'i-4'], '2027-03-10');
    await db.custody.cancel(form.id);
    expect(await db.items.get('i-4')).toMatchObject({ companyId: 'co-2', status: 'in_stock' });
    expect(await db.items.get('i-1')).toMatchObject({ companyId: 'co-1', status: 'in_stock' });
    expect(await db.items.listIncoming('co-1')).toEqual([]);
    expect(await moves()).toHaveLength(0);
    expect((await db.custody.itemsOf(form.id)).map((it) => it.id).sort()).toEqual(['i-1', 'i-4']);
  });

  it('refuses an item whose serial the company of the employee already has, and an item with no company', async () => {
    db = seed([item('i-9', 'Dell XPS spare', 'dx-13')]);
    await db.auth.signIn('admin@example.com', 'secret12');
    await expect(give('e-1', ['i-4'], '2027-03-10')).rejects.toThrow(/already has an item with the same serial number: Dell XPS/);
    expect(await status(db, 'i-4')).toBe('in_stock');
    await db.imports.stockItem({ companyId: null, supplier: null, input: input('Orphan', 'ORPH1'), ordinal: 1 });
    const [orphan] = await db.items.listWithoutCompany();
    await expect(give('e-1', [orphan!.id], '2027-03-10')).rejects.toThrow(/without a company/);
  });

  it('keeps the suppliers as a list of names', async () => {
    const first = await db.suppliers.create('  Northgate Devices ');
    expect(first.name).toBe('Northgate Devices');
    await expect(db.suppliers.create('northgate devices')).rejects.toThrow(/already exists/);
    await db.suppliers.create('Blue Dune Supplies');
    expect((await db.suppliers.rename(first.id, 'Northgate')).name).toBe('Northgate');
    await expect(db.suppliers.rename(first.id, 'Blue Dune Supplies')).rejects.toThrow(/already exists/);
    expect((await db.suppliers.list()).map((s) => s.name)).toEqual(['Blue Dune Supplies', 'Northgate']);
    await db.items.create(null, { ...input('MacBook Air 13" M4', 'UNP0'), supplierId: first.id });
    await expect(db.suppliers.remove(first.id)).rejects.toThrow(/still has items/);
    await db.suppliers.remove((await db.suppliers.list())[0]!.id);
    expect((await db.suppliers.list()).map((s) => s.name)).toEqual(['Northgate']);
  });

  it('holds new items in Unpaid stock, apart from the items with no company, and only they are New', async () => {
    const supplier = await db.suppliers.create('Northgate Devices');
    const mac = await db.items.create(null, { ...input('MacBook Air 13" M4', 'UNP1'), supplierId: supplier.id });
    expect(mac).toMatchObject({ companyId: null, supplierId: supplier.id, condition: 'new', status: 'in_stock' });
    expect((await db.items.listUnpaid()).map((it) => it.id)).toEqual([mac.id]);
    expect(await db.items.listWithoutCompany()).toEqual([]);
    expect(await db.items.list('co-1')).toHaveLength(3);

    await expect(db.items.create('co-1', { ...input('Not new', 'N1'), condition: 'new' })).rejects.toThrow(/Only an item in Unpaid stock is New/);
    await expect(db.items.create('co-1', { ...input('With supplier', 'N2'), supplierId: supplier.id })).rejects.toThrow(/Only an item added to Unpaid stock has a supplier/);
    await expect(db.items.update('i-1', { condition: 'new' })).rejects.toThrow(/New again only by going back to Unpaid stock/);
    await expect(db.items.update(mac.id, { condition: 'used' })).rejects.toThrow(/An item in Unpaid stock is New/);
    await expect(db.items.update('i-1', { supplierId: supplier.id })).rejects.toThrow(/cannot change the supplier/);
    await expect(db.items.setCompany(mac.id, 'co-1')).rejects.toThrow(/Unpaid stock/);
    const other = await db.suppliers.create('Blue Dune Supplies');
    expect((await db.items.update(mac.id, { supplierId: other.id })).supplierId).toBe(other.id);
  });

  it('gives an Unpaid stock item to an employee of any company: it stays in Unpaid stock until signed, and goes back on a cancel', async () => {
    const supplier = await db.suppliers.create('Northgate Devices');
    const mac = await db.items.create(null, { ...input('MacBook Air 13" M4', 'UNP1'), supplierId: supplier.id });
    const cancelled = await db.custody.create({ employeeId: 'e-3', items: [{ itemId: mac.id, condition: 'new' }], issuedOn: '2027-02-01', notes: '' });
    expect(cancelled).toMatchObject({ companyId: 'co-2', number: 'LAMSA-2027-0001' });
    expect(await db.items.get(mac.id)).toMatchObject({ companyId: null, status: 'on_hold', condition: 'new' });
    expect((await db.custody.listItems('co-2')).find((l) => l.itemId === mac.id)?.condition).toBe('new');
    expect((await db.assignments.listForItems([mac.id])).map((a) => a.employeeName)).toEqual(['Hana']);
    await db.custody.cancel(cancelled.id);
    expect(await db.items.get(mac.id)).toMatchObject({ companyId: null, status: 'in_stock', condition: 'new' });
    expect((await db.items.listUnpaid()).map((it) => it.id)).toEqual([mac.id]);

    const form = await db.custody.create({ employeeId: 'e-3', items: [{ itemId: mac.id, condition: 'new' }], issuedOn: '2027-02-01', notes: '' });
    await db.custody.uploadSigned(form.id, signed, '2027-02-02');
    expect(await db.items.get(mac.id)).toMatchObject({ companyId: 'co-2', supplierId: supplier.id, status: 'assigned', condition: 'new' });
    expect(await db.items.listUnpaid()).toEqual([]);
    expect((await moves())[0]).toMatchObject({ entityId: mac.id, employeeId: 'e-3', details: { from_company: 'Unpaid stock', to_company: 'Lamsa', document: form.number, reason: 'acknowledgement' } });
  });

  it('returns it to the stock of the employee company as Used, or still New within seven days of the handover', async () => {
    const supplier = await db.suppliers.create('Northgate Devices');
    const quick = await db.items.create(null, { ...input('MacBook Air 13" M4', 'UNP1'), supplierId: supplier.id });
    const week = await db.items.create(null, { ...input('MacBook Air 13" M4', 'UNP2'), supplierId: supplier.id });
    const late = await db.items.create(null, { ...input('MacBook Air 13" M4', 'UNP3'), supplierId: supplier.id });
    await lend('e-3', [quick.id], '2027-02-01', '2027-02-03');
    await lend('e-3', [week.id], '2027-02-01', '2027-02-08');
    await lend('e-3', [late.id], '2027-02-01', '2027-02-09');
    expect(await db.items.get(quick.id)).toMatchObject({ companyId: 'co-2', status: 'in_stock', condition: 'new' });
    expect(await db.items.get(week.id)).toMatchObject({ companyId: 'co-2', status: 'in_stock', condition: 'new' });
    expect(await db.items.get(late.id)).toMatchObject({ companyId: 'co-2', status: 'in_stock', condition: 'used' });
    await lend('e-3', ['i-4'], '2027-02-01', '2027-02-02');
    expect((await db.items.get('i-4'))?.condition).toBe('used');
  });

  it('lets an administrator send it back to Unpaid stock: New again, with a note and a log entry', async () => {
    const supplier = await db.suppliers.create('Northgate Devices');
    const mac = await db.items.create(null, { ...input('MacBook Air 13" M4', 'UNP1'), supplierId: supplier.id, notes: 'Sealed box' });
    await expect(db.items.returnToUnpaidStock(mac.id)).rejects.toThrow(/already in Unpaid stock/);
    await expect(db.items.returnToUnpaidStock('i-1')).rejects.toThrow(/did not come from Unpaid stock/);
    await db.custody.uploadSigned((await give('e-3', [mac.id], '2027-02-01')).id, signed, '2027-02-01');
    await expect(db.items.returnToUnpaidStock(mac.id)).rejects.toThrow(/Only an item in stock/);
    await db.custody.uploadSigned((await db.custody.createReturn({ employeeId: 'e-3', itemIds: [mac.id], issuedOn: '2027-03-15', notes: '' })).id, signed, '2027-03-15');
    expect((await db.items.get(mac.id))?.condition).toBe('used');

    const back = await db.items.returnToUnpaidStock(mac.id);
    expect(back).toMatchObject({ companyId: null, supplierId: supplier.id, condition: 'new', status: 'in_stock' });
    expect(back.notes).toMatch(/^Sealed box\nBack in Unpaid stock on \d\d\/\d\d\/\d{4}: it went to Lamsa, held by Hana from 01\/02\/2027 to 15\/03\/2027, and came back\.$/);
    expect((await db.items.listUnpaid()).map((it) => it.id)).toEqual([mac.id]);
    expect((await moves())[0]).toMatchObject({ entityId: mac.id, employeeId: 'e-3', companyId: 'co-2', details: { employee: 'Hana', from_company: 'Lamsa', to_company: 'Unpaid stock', reason: 'back_to_unpaid_stock' } });
    expect((await db.assignments.listForItems([mac.id])).map((a) => [a.employeeName, a.returnedOn])).toEqual([['Hana', '2027-03-15']]);
  });

  it('imports an Unpaid stock row once, creating its supplier when it is not on the list', async () => {
    const row = { companyId: null, supplier: 'Blue Dune Supplies', input: { ...input('MacBook Air 15" M4', 'IMP1'), condition: 'new' as const }, ordinal: 1 };
    expect(await db.imports.stockItem(row)).toEqual({ created: true });
    expect(await db.imports.stockItem({ ...row, supplier: 'blue dune supplies' })).toEqual({ created: false });
    const [supplier] = await db.suppliers.list();
    expect(await db.suppliers.list()).toHaveLength(1);
    expect(await db.items.listUnpaid()).toMatchObject([{ serial: 'IMP1', supplierId: supplier!.id, condition: 'new', companyId: null }]);
    await expect(db.imports.stockItem({ ...row, companyId: 'co-1' })).rejects.toThrow(/goes to Unpaid stock and has no company/);
  });
});

describe('memory data source: maintenance', () => {
  let db: DataSource;
  beforeEach(async () => {
    db = seed();
    await db.auth.signIn('admin@example.com', 'secret12');
  });
  const steps = async () => (await db.activity.list(emptyFilter(), { limit: 100 })).entries.filter((e) => e.action === 'maintenance').map((e) => [e.details?.step, e.entityId]).reverse();
  const hold = async (employeeId: string, itemIds: string[]) => db.custody.uploadSigned((await ack(db, employeeId, itemIds)).id, signed, '2027-03-12');
  const quote = new File(['q'], 'quotation.pdf', { type: 'application/pdf' });
  const invoice = new File(['i'], 'invoice.pdf', { type: 'application/pdf' });
  const fix = async (caseId: string, paidBy: 'company' | 'employee' = 'company', cost = 150) => {
    await db.maintenance.markCameBack(caseId);
    return db.maintenance.saveInvoice(caseId, { file: invoice, cost, paidBy });
  };

  it('sends a stock item to maintenance and back: the problem and the day are recorded', async () => {
    await expect(db.maintenance.enter({ itemId: 'i-3', problem: '  ', maintenanceCompanyId: 'mco-1', temporaryItemId: null })).rejects.toThrow(/Describe the problem/);
    const entry = await db.maintenance.enter({ itemId: 'i-3', problem: ' Does not charge ', maintenanceCompanyId: 'mco-1', temporaryItemId: null });
    expect(entry).toMatchObject({ itemId: 'i-3', companyId: 'co-1', list: 'repairable', problem: 'Does not charge', employeeId: null, temporaryItemId: null, closedOn: null });
    expect(entry.enteredOn).toMatch(/^\d{4}-\d\d-\d\d$/);
    expect(await status(db, 'i-3')).toBe('maintenance');
    expect(await db.maintenance.list('co-1')).toHaveLength(1);
    expect(await db.maintenance.list('co-2')).toHaveLength(0);
    await expect(ack(db, 'e-1', ['i-3'])).rejects.toThrow(/Not in stock/);
    await expect(db.maintenance.enter({ itemId: 'i-3', problem: 'Again', maintenanceCompanyId: 'mco-1', temporaryItemId: null })).rejects.toThrow(/Only an item in stock or assigned/);
    await expect(db.items.remove('i-3')).rejects.toThrow(/cannot be deleted/);

    expect((await fix(entry.id)).closedOn).not.toBeNull();
    expect(await status(db, 'i-3')).toBe('in_stock');
    expect(await db.maintenance.list('co-1')).toHaveLength(0);
    await expect(db.maintenance.markCameBack(entry.id)).rejects.toThrow(/already left maintenance/);
    expect(await steps()).toEqual([['entered', 'i-3'], ['came_back', 'i-3'], ['invoice', 'i-3']]);
  });

  it('keeps an employee device linked to the employee and its acknowledgement, with a temporary device meanwhile', async () => {
    const form = await hold('e-1', ['i-1']);
    await expect(db.maintenance.enter({ itemId: 'i-3', problem: 'x', maintenanceCompanyId: 'mco-1', temporaryItemId: 'i-2' })).rejects.toThrow(/Only a device held by an employee/);
    await expect(db.maintenance.enter({ itemId: 'i-1', problem: 'x', maintenanceCompanyId: 'mco-1', temporaryItemId: 'i-4' })).rejects.toThrow(/stock of the same company/);
    const entry = await db.maintenance.enter({ itemId: 'i-1', problem: 'Keyboard fails', maintenanceCompanyId: 'mco-1', temporaryItemId: 'i-2' });
    expect(entry).toMatchObject({ employeeId: 'e-1', employeeName: 'Sara', temporaryItemId: 'i-2' });
    expect(await status(db, 'i-1')).toBe('maintenance');
    expect(await status(db, 'i-2')).toBe('temporary');
    const open = (await db.assignments.list('co-1')).filter((a) => a.returnedOn === null);
    expect(open.map((a) => [a.itemId, a.employeeId, a.custodyFormId]).sort()).toEqual([['i-1', 'e-1', form.id], ['i-2', 'e-1', null]]);
    expect((await db.custody.listItems('co-1')).find((l) => l.itemId === 'i-1')?.lineStatus).toBe('live');

    await expect(db.custody.createClearance({ employeeId: 'e-1', issuedOn: '2027-04-01', notes: '' })).rejects.toThrow(/in maintenance or a temporary device/);
    await expect(db.custody.createCompanyTransfer({ employeeId: 'e-1', toCompanyId: 'co-2', issuedOn: '2027-04-01', notes: '' })).rejects.toThrow(/in maintenance or a temporary device/);
    await expect(db.custody.createReturn({ employeeId: 'e-1', itemIds: ['i-1'], issuedOn: '2027-04-01', notes: '' })).rejects.toThrow(/Only items assigned/);

    await fix(entry.id, 'employee');
    expect(await status(db, 'i-1')).toBe('assigned');
    expect(await status(db, 'i-2')).toBe('in_stock');
    expect((await db.assignments.list('co-1')).filter((a) => a.returnedOn === null).map((a) => a.itemId)).toEqual(['i-1']);
    expect((await db.assignments.listForItems(['i-2']))[0]).toMatchObject({ returnReason: 'temporary_returned', custodyFormId: null });
    expect(await steps()).toEqual([['entered', 'i-1'], ['temporary_given', 'i-2'], ['came_back', 'i-1'], ['temporary_returned', 'i-2'], ['invoice', 'i-1']]);
  });

  it('records the quotation, then the decision: repaired, or not repaired and on the Damaged list', async () => {
    const entry = await db.maintenance.enter({ itemId: 'i-3', problem: 'Screen', maintenanceCompanyId: 'mco-1', temporaryItemId: null });
    await expect(db.maintenance.approveRepair(entry.id)).rejects.toThrow(/Upload the quotation first/);
    const quoted = await db.maintenance.saveQuotation(entry.id, { file: quote, cost: 320.5 });
    expect(quoted).toMatchObject({ maintenanceCompanyId: 'mco-1', cost: 320.5, repairApproved: false });
    expect(await db.custody.download(quoted.quotationPath!)).toBeInstanceOf(Blob);
    expect((await db.maintenance.approveRepair(entry.id)).repairApproved).toBe(true);

    const damaged = await db.maintenance.moveTo(entry.id, 'damaged');
    expect(damaged).toMatchObject({ list: 'damaged', repairApproved: false, closedOn: null });
    expect(await status(db, 'i-3')).toBe('damaged');
    await expect(db.maintenance.moveTo(entry.id, 'damaged')).rejects.toThrow(/already on that list/);
    await expect(db.maintenance.markCameBack(entry.id)).rejects.toThrow(/Repairable list/);
    expect((await db.maintenance.moveTo(entry.id, 'repairable')).list).toBe('repairable');
    expect(await status(db, 'i-3')).toBe('maintenance');
    await db.maintenance.backToStock(entry.id);
    expect(await status(db, 'i-3')).toBe('in_stock');
    expect((await steps()).map(([step]) => step)).toEqual(['entered', 'quotation', 'repair_approved', 'moved_to_damaged', 'moved_to_repairable', 'back_to_stock']);
  });

  it('takes a damaged device from its employee and leaves the temporary one with them, to return or to acknowledge', async () => {
    const form = await hold('e-1', ['i-1']);
    const entry = await db.maintenance.enter({ itemId: 'i-1', problem: 'Liquid damage', maintenanceCompanyId: 'mco-1', temporaryItemId: 'i-2' });
    await db.maintenance.moveTo(entry.id, 'damaged');
    expect(await status(db, 'i-1')).toBe('damaged');
    expect((await db.assignments.listForItems(['i-1']))[0]).toMatchObject({ returnReason: 'damaged', employeeId: 'e-1' });
    expect((await db.custody.listItems('co-1')).find((l) => l.custodyFormId === form.id)?.lineStatus).toBe('released');
    expect(await status(db, 'i-2')).toBe('temporary');
    await db.maintenance.moveTo(entry.id, 'repairable');
    await fix(entry.id);
    expect(await status(db, 'i-1')).toBe('in_stock');
    expect(await status(db, 'i-2')).toBe('in_stock');

    await hold('e-2', ['i-1']);
    const again = await db.maintenance.enter({ itemId: 'i-1', problem: 'Liquid damage again', maintenanceCompanyId: 'mco-1', temporaryItemId: 'i-2' });
    await db.maintenance.moveTo(again.id, 'damaged');
    await expect(ack(db, 'e-1', ['i-2'])).rejects.toThrow(/Not in stock/);
    const kept = await ack(db, 'e-2', ['i-2']);
    expect(await status(db, 'i-2')).toBe('on_hold');
    expect((await db.assignments.listForItems(['i-2'])).filter((a) => a.returnedOn === null)).toMatchObject([{ employeeId: 'e-2', custodyFormId: kept.id }]);
    await db.custody.uploadSigned(kept.id, signed, '2027-04-02');
    expect(await status(db, 'i-2')).toBe('assigned');
    await expect(db.maintenance.returnTemporary('i-2')).rejects.toThrow(/not a temporary device/);
  });

  it('returns a temporary device to stock by hand', async () => {
    await hold('e-1', ['i-1']);
    await db.maintenance.enter({ itemId: 'i-1', problem: 'Battery', maintenanceCompanyId: 'mco-1', temporaryItemId: 'i-2' });
    expect(await db.maintenance.returnTemporary('i-2')).toMatchObject({ id: 'i-2', status: 'in_stock' });
    expect(await status(db, 'i-1')).toBe('maintenance');
  });

  it('leaves a device in maintenance when its employee is deleted by an administrator', async () => {
    await hold('e-1', ['i-1']);
    const entry = await db.maintenance.enter({ itemId: 'i-1', problem: 'Battery', maintenanceCompanyId: 'mco-1', temporaryItemId: 'i-2' });
    await db.employees.remove('e-1');
    expect(await status(db, 'i-1')).toBe('maintenance');
    expect(await status(db, 'i-2')).toBe('in_stock');
    expect((await db.maintenance.list('co-1'))[0]).toMatchObject({ id: entry.id, employeeName: 'Sara' });
    await fix(entry.id);
    expect(await status(db, 'i-1')).toBe('in_stock');
  });

  it('needs the maintenance company, and keeps a device that came back on hold until its invoice', async () => {
    await expect(db.maintenance.enter({ itemId: 'i-3', problem: 'Screen', maintenanceCompanyId: '', temporaryItemId: null })).rejects.toThrow(/maintenance company/);
    const entry = await db.maintenance.enter({ itemId: 'i-3', problem: 'Screen', maintenanceCompanyId: 'mco-1', temporaryItemId: null });
    await expect(db.maintenance.saveInvoice(entry.id, { file: invoice, cost: 90, paidBy: 'company' })).rejects.toThrow(/came back first/);
    const back = await db.maintenance.markCameBack(entry.id);
    expect(back.returnedOn).toMatch(/^\d{4}-\d\d-\d\d$/);
    expect(await status(db, 'i-3')).toBe('maintenance');
    expect(await db.maintenance.list('co-1')).toHaveLength(1);
    await expect(db.maintenance.markCameBack(entry.id)).rejects.toThrow(/already came back/);
    await expect(db.maintenance.saveInvoice(entry.id, { file: invoice, cost: 90, paidBy: 'employee' })).rejects.toThrow(/only the company/);
    const closed = await db.maintenance.saveInvoice(entry.id, { file: invoice, cost: 90, paidBy: 'company' });
    expect(closed).toMatchObject({ invoiceCost: 90, paidBy: 'company' });
    expect(await db.custody.download(closed.invoicePath!)).toBeInstanceOf(Blob);
    expect(await status(db, 'i-3')).toBe('in_stock');
  });

  it('lists every invoiced repair, of every company, for the spending report', async () => {
    await hold('e-1', ['i-1']);
    const employees = await db.maintenance.enter({ itemId: 'i-1', problem: 'Hinge', maintenanceCompanyId: 'mco-1', temporaryItemId: null });
    await fix(employees.id, 'employee', 200);
    const company = await db.maintenance.enter({ itemId: 'i-4', problem: 'Fan', maintenanceCompanyId: 'mco-1', temporaryItemId: null });
    await fix(company.id, 'company', 75.5);
    await db.maintenance.enter({ itemId: 'i-3', problem: 'Open still', maintenanceCompanyId: 'mco-1', temporaryItemId: null });
    expect((await db.maintenance.listInvoiced()).map((c) => [c.companyId, c.paidBy, c.invoiceCost]).sort()).toEqual([['co-1', 'employee', 200], ['co-2', 'company', 75.5]]);
  });

  it('adds and edits maintenance companies', async () => {
    await expect(db.maintenanceCompanies.create({ nameEn: ' ', nameAr: 'ا', mobile: '', email: '' })).rejects.toThrow(/name in English/);
    const added = await db.maintenanceCompanies.create({ nameEn: ' Byte Clinic ', nameAr: 'عيادة البايت', mobile: '+966500000001', email: 'help@byte.example' });
    expect(added).toMatchObject({ nameEn: 'Byte Clinic', nameAr: 'عيادة البايت' });
    expect((await db.maintenanceCompanies.update(added.id, { ...added, mobile: '+966500000002' })).mobile).toBe('+966500000002');
    expect((await db.maintenanceCompanies.list()).map((c) => c.nameEn)).toEqual(['Byte Clinic', 'Fix Corner']);
  });

  it('writes supplier changes to the activity log', async () => {
    const supplier = await db.suppliers.create('Northgate Devices');
    await db.suppliers.rename(supplier.id, 'Northgate');
    await db.suppliers.remove(supplier.id);
    const log = (await db.activity.list({ ...emptyFilter(), entityType: 'supplier' }, { limit: 10 })).entries.reverse();
    expect(log.map((e) => [e.action, e.entityLabel])).toEqual([['created', 'Northgate Devices'], ['updated', 'Northgate'], ['trashed', 'Northgate']]);
    expect(log[1]?.changes).toEqual({ name: { from: 'Northgate Devices', to: 'Northgate' } });
  });
});

describe('memory data source: permissions and the return form', () => {
  let db: DataSource;
  beforeEach(async () => {
    db = seed();
    await db.auth.signIn('admin@example.com', 'secret12');
  });

  it('lets the owner change every role, and an IT user only the three others, without showing them the IT column', async () => {
    expect(Object.keys(await db.permissions.list())).toEqual(['admin', 'viewer', 'procurement_manager', 'procurement']);
    await db.permissions.set('admin', 'activity', 'hidden');
    await db.auth.setDemoRole!('admin');
    expect(Object.keys(await db.permissions.list())).toEqual(['viewer', 'procurement_manager', 'procurement']);
    expect((await db.permissions.mine()).activity).toBe('hidden');
    await expect(db.permissions.set('admin', 'activity', 'view')).rejects.toThrow(/cannot do this/);
    await db.permissions.set('viewer', 'employee.national_id', 'view');
    await db.auth.setDemoRole!('viewer');
    await expect(db.permissions.list()).resolves.toEqual({});
    await expect(db.permissions.set('viewer', 'activity', 'edit')).rejects.toThrow(/cannot do this/);
  });

  it('gives each role only the data its levels allow, and refuses what it may not change', async () => {
    await db.employees.update('e-1', { nationalId: '1000000001', phone: '+966500000003', email: 'sara@example.com' });
    await db.items.update('i-1', { notes: 'Sealed' });
    await db.auth.setDemoRole!('viewer');
    expect(await db.employees.get('e-1')).toMatchObject({ nationalId: '', phone: '+966500000003', email: 'sara@example.com' });
    expect((await db.items.get('i-1'))?.notes).toBe('Sealed');
    await expect(db.employees.update('e-1', { name: 'Changed' })).rejects.toThrow(/cannot do this/);
    await db.auth.signIn('admin@example.com', 'secret12');
    await db.permissions.set('viewer', 'item.notes', 'hidden');
    await db.auth.setDemoRole!('viewer');
    expect((await db.items.get('i-1'))?.notes).toBe('');
    await db.auth.setDemoRole!('procurement');
    await expect(db.employees.list('co-1')).resolves.toEqual([]);
  });

  it('empties the basic data of an employee and the details of an item for a role that does not see them', async () => {
    await db.permissions.set('viewer', 'employee.basic', 'hidden');
    await db.permissions.set('viewer', 'item.details', 'hidden');
    const before = await db.items.get('i-1');
    await db.auth.setDemoRole!('viewer');
    expect(await db.employees.get('e-1')).toMatchObject({ employeeNumber: '', position: '', department: '', managerName: '' });
    expect((await db.employees.get('e-1'))?.name).not.toBe('');
    expect(await db.items.get('i-1')).toMatchObject({ serial: null, brand: '', model: '', category: '', specs: '', name: before?.name });
  });

  it('keeps the owner account from every other user: only the owner changes or resets it, and nobody removes it', async () => {
    db = seed([], [{ id: 'user-admin@example.com', email: 'admin@example.com', displayName: 'Owner', position: '', role: 'admin', isOwner: true, createdAt: '2026-01-01T00:00:00Z', lastSignInAt: null }]);
    await db.auth.signIn('admin@example.com', 'secret12');
    const owner = (await db.users.list()).find((u) => u.isOwner);
    expect(owner).toBeDefined();
    await db.auth.setDemoRole!('admin');
    await expect(db.users.update(owner!.id, { displayName: 'Changed' })).rejects.toThrow(/cannot do this/);
    await expect(db.users.update(owner!.id, { role: 'viewer' })).rejects.toThrow(/cannot do this/);
    await expect(db.users.resetPassword(owner!.id, 'Default-123')).rejects.toThrow(/cannot do this/);
    await expect(db.users.remove(owner!.id)).rejects.toThrow(/cannot do this/);
  });

  it('changes the supplier of an item only while it is in Unpaid stock, and only for who changes Unpaid stock', async () => {
    const supplier = await db.suppliers.create('ZZ First Supplies');
    const other = await db.suppliers.create('ZZ Other Supplies');
    const unpaid = await db.items.create(null, { kind: 'device', category: 'Laptop', name: 'ZZ Unpaid laptop', brand: '', model: '', serial: 'ZZSUP1', specs: '', condition: 'new', rating: '', color: '', notes: '', supplierId: supplier.id });
    await expect(db.items.update(unpaid.id, { supplierId: other.id })).resolves.toMatchObject({ supplierId: other.id });
    await db.auth.setDemoRole!('procurement');
    await expect(db.items.update(unpaid.id, { supplierId: supplier.id })).rejects.toThrow(/cannot/);
  });

  it('makes a return form with the condition each item comes back in, and applies it with the signed copy', async () => {
    db = seed([{ ...item('i-5', 'Pixel 9', 'PX9'), condition: 'new' }]);
    await db.auth.signIn('admin@example.com', 'secret12');
    const form = await ack(db, 'e-1', ['i-5', 'i-2']);
    await db.custody.uploadSigned(form.id, signed, '2027-03-12');
    await expect(db.custody.createReturn({ employeeId: 'e-1', itemIds: ['i-5', 'i-2'], issuedOn: '2027-03-13', notes: '', conditions: { 'i-5': 'used' } })).rejects.toThrow(/Choose the condition/);
    await expect(db.custody.createReturn({ employeeId: 'e-1', itemIds: ['i-2'], issuedOn: '2027-03-13', notes: '', conditions: { 'i-2': 'new' } })).rejects.toThrow(/Choose the condition/);
    const ret = await db.custody.createReturn({ employeeId: 'e-1', itemIds: ['i-5', 'i-2'], issuedOn: '2027-03-13', notes: '', conditions: { 'i-5': 'used', 'i-2': 'used' } });
    expect((await db.custody.listItems('co-1')).filter((l) => l.custodyFormId === ret.id).map((l) => [l.itemId, l.chosenCondition]).sort()).toEqual([['i-2', 'used'], ['i-5', 'used']]);
    await db.custody.uploadSigned(ret.id, signed, '2027-03-14');
    expect(await db.items.get('i-5')).toMatchObject({ status: 'in_stock', condition: 'used' });
  });
});

describe('memory data source: demo sign-in', () => {
  it('signs any email and password in once, as the owner with full access', async () => {
    const db = seed();
    await expect(db.auth.signIn('', 'anything')).rejects.toThrow(/Enter an email/);
    await db.auth.signIn('Visitor@example.com', 'anything');
    expect(await db.auth.getProfile()).toMatchObject({ email: 'Visitor@example.com', role: 'admin', isOwner: true, mustChangePassword: false });
  });

  it('opens as any role without an email, and again as another after signing out', async () => {
    const db = seed();
    await db.auth.setDemoRole!('viewer');
    expect(await db.auth.getSession()).toMatchObject({ email: 'visitor@example.com' });
    expect(await db.auth.getProfile()).toMatchObject({ role: 'viewer', isOwner: false });
    await db.auth.signOut();
    expect(await db.auth.getSession()).toBeNull();
    await db.auth.setDemoRole!('owner');
    expect(await db.auth.getProfile()).toMatchObject({ role: 'admin', isOwner: true });
  });

  it('switches the role without signing out', async () => {
    const db = seed();
    await db.auth.signIn('visitor@example.com', 'anything');
    await db.auth.setDemoRole!('procurement');
    expect(await db.auth.getProfile()).toMatchObject({ role: 'procurement', isOwner: false });
    await expect(db.users.list()).rejects.toThrow(/cannot do this/);
    await db.auth.setDemoRole!('owner');
    expect(await db.auth.getProfile()).toMatchObject({ role: 'admin', isOwner: true });
  });
});
