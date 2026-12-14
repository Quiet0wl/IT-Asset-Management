import { beforeEach, describe, expect, it } from 'vitest';
import type { DataSource } from '@/data/source';
import type { Company, CustodyForm, Employee, Item } from '@/data/types';
import { createMemorySource } from './index';

const OWNER = 'owner@example.com';
const IT = 'admin@example.com';
const company = (id: string, name: string): Company => ({ id, name, code: name.toUpperCase(), color: '#666666', sortOrder: 1, logoPath: null, legalName: '' });
const ts = '2027-01-01T00:00:00.000Z';
const employee = (id: string, name: string, employeeNumber: string, companyId = 'co-1'): Employee => ({
  id, companyId, name, employeeNumber, email: '', phone: '', nationalId: '', department: '', position: '', managerName: '', managerNumber: '', positionAr: '', departmentNumber: '', job: '', status: 'active',
  joinedOn: null, leftOn: null, hrInactive: false, hrInactiveOn: null, createdAt: ts, updatedAt: ts,
});
const item = (id: string, name: string, serial: string | null, condition: Item['condition'] = 'used'): Item => ({
  id, companyId: 'co-1', supplierId: null, kind: 'device', category: '', name, brand: '', model: '', serial, specs: '', condition, rating: '', color: '',
  status: 'in_stock', source: 'manual', notes: '', createdAt: ts, updatedAt: ts,
});
const signed = new File(['x'], 'signed.pdf', { type: 'application/pdf' });

describe('memory data source: documents, numbers and Recovery', () => {
  let db: DataSource;
  beforeEach(async () => {
    db = createMemorySource({
      companies: [company('co-1', 'Nukhbawi'), company('co-2', 'Lamsa')],
      employees: [employee('e-1', 'Sara', 'ZZE0001'), employee('e-2', 'Omar', 'ZZE0002'), employee('e-3', 'Hana', 'ZZE0003')],
      items: [item('i-1', 'MacBook Pro 14', 'ZZSER1'), item('i-2', 'Magic Mouse', 'ZZSER2'), item('i-3', 'iPhone 15', null)],
      assignments: [], custodyForms: [], custodyItems: [], activity: [], users: [],
    });
    await db.auth.signIn(IT, 'secret12');
    await db.auth.setDemoRole!('admin');
  });
  const state = async (id: string) => (await db.items.get(id))?.status;
  const holder = async (itemId: string) => (await db.assignments.listForItems([itemId])).find((a) => a.returnedOn === null);
  const give = (employeeId: string, itemIds: string[], issuedOn = '2027-03-10') => db.custody.create({ employeeId, items: itemIds.map((itemId) => ({ itemId, condition: 'used' })), issuedOn, notes: '' });
  const giveSigned = async (employeeId: string, itemIds: string[], on = '2027-03-10'): Promise<CustodyForm> => db.custody.uploadSigned((await give(employeeId, itemIds, on)).id, signed, on);
  const actions = async () => (await db.activity.list({ companyId: null, search: '', source: '', action: '', entityType: '', entityId: '', employeeId: '', actorId: '', from: '', to: '' }, { limit: 100 })).entries.map((e) => e.action);

  it('frees the number of a document cancelled before its signed copy, and gives it to the next one', async () => {
    const first = await give('e-1', ['i-1']);
    expect(first.number).toBe('NUKHBAWI-2027-0001');
    expect(await db.custody.cancel(first.id)).toMatchObject({ status: 'void', number: 'N/A', cancelledNumber: 'NUKHBAWI-2027-0001' });
    const second = await giveSigned('e-1', ['i-1']);
    expect(second.number).toBe('NUKHBAWI-2027-0001');
    expect(await db.custody.cancel(second.id)).toMatchObject({ status: 'void', number: 'NUKHBAWI-2027-0001', cancelledNumber: null });
    expect((await give('e-1', ['i-1'])).number).toBe('NUKHBAWI-2027-0002');
  });

  it('sends each item of a cancelled transfer to stock or back to the previous holder', async () => {
    const original = await giveSigned('e-1', ['i-1', 'i-2']);
    const transfer = await db.custody.createTransfer({ itemIds: ['i-1', 'i-2'], toEmployeeId: 'e-2', issuedOn: '2027-06-01', notes: '' });
    await db.custody.cancel(transfer.id, { 'i-1': 'previous', 'i-2': 'stock' });
    expect([await state('i-1'), await state('i-2')]).toEqual(['assigned', 'in_stock']);
    expect(await holder('i-1')).toMatchObject({ employeeId: 'e-1', custodyFormId: original.id });
    expect(await holder('i-2')).toBeUndefined();
    expect(await actions()).toContain('returned_to_holder');
    expect((await db.custody.itemsOf(original.id)).map((it) => it.id)).toContain('i-1');
    expect((await db.custody.get(original.id))?.status).toBe('signed');
  });

  it('refuses the previous holder when they are inactive, and when the item did not come from a transfer, changing nothing', async () => {
    await giveSigned('e-1', ['i-1']);
    const transfer = await db.custody.createTransfer({ itemIds: ['i-1'], toEmployeeId: 'e-2', issuedOn: '2027-06-01', notes: '' });
    await db.employees.deactivate('e-1', '2027-06-02');
    await expect(db.custody.cancel(transfer.id, { 'i-1': 'previous' })).rejects.toThrow(/previous holder of MacBook Pro 14 is inactive or deleted/);
    expect(await state('i-1')).toBe('on_hold');
    expect((await db.custody.get(transfer.id))?.status).not.toBe('void');
    const plain = await give('e-3', ['i-3']);
    await expect(db.custody.cancel(plain.id, { 'i-3': 'previous' })).rejects.toThrow(/did not come from a transfer/);
    expect(await state('i-3')).toBe('on_hold');
  });

  it('removes a signed copy: the document waits again and its items are as before the upload', async () => {
    const ack = await giveSigned('e-1', ['i-1']);
    expect(await db.custody.removeSigned(ack.id)).toMatchObject({ status: 'draft', signedPath: null, signedOn: null, number: ack.number });
    expect(await state('i-1')).toBe('on_hold');
    expect(await holder('i-1')).toMatchObject({ employeeId: 'e-1', custodyFormId: ack.id });
    await expect(db.custody.removeSigned(ack.id)).rejects.toThrow(/no signed copy/);

    await db.custody.uploadSigned(ack.id, signed, '2027-03-12');
    const back = await db.custody.createReturn({ employeeId: 'e-1', itemIds: ['i-1'], issuedOn: '2027-04-01', notes: '' });
    await db.custody.uploadSigned(back.id, signed, '2027-04-02');
    expect(await state('i-1')).toBe('in_stock');
    await db.custody.removeSigned(back.id);
    expect(await state('i-1')).toBe('pending_return');
    expect(await holder('i-1')).toMatchObject({ employeeId: 'e-1', custodyFormId: ack.id });
    expect(await actions()).toContain('signed_copy_removed');
  });

  it('does not remove the signed copy of an acknowledgement whose item has moved on', async () => {
    const ack = await giveSigned('e-1', ['i-1']);
    await db.custody.createReturn({ employeeId: 'e-1', itemIds: ['i-1'], issuedOn: '2027-04-01', notes: '' });
    await expect(db.custody.removeSigned(ack.id)).rejects.toThrow(/MacBook Pro 14 has moved on since the signed copy was uploaded \(it is pending return\)/);
    await expect(db.custody.cancel(ack.id)).rejects.toThrow(/moved on/);
    expect((await db.custody.get(ack.id))?.status).toBe('signed');
  });

  it('replaces a signed copy with another file and keeps everything else', async () => {
    const ack = await giveSigned('e-1', ['i-1']);
    const replaced = await db.custody.replaceSigned(ack.id, new File(['y'], 'second.pdf', { type: 'application/pdf' }));
    expect(replaced).toMatchObject({ status: 'signed', signedOn: ack.signedOn, number: ack.number });
    expect(replaced.signedPath).not.toBe(ack.signedPath);
    expect(await state('i-1')).toBe('assigned');
    expect(await actions()).toContain('signed_copy_replaced');
    const waiting = await give('e-2', ['i-2']);
    await expect(db.custody.replaceSigned(waiting.id, signed)).rejects.toThrow(/no signed copy/);
  });

  it('takes items back with the condition of each: required, and New only for an item still New', async () => {
    await giveSigned('e-1', ['i-1']);
    await expect(db.custody.takeBack([{ itemId: 'i-1', condition: 'new' }], '2027-05-01')).rejects.toThrow(/MacBook Pro 14 is Used: it cannot come back New/);
    expect(await state('i-1')).toBe('assigned');
    await db.custody.takeBack([{ itemId: 'i-1', condition: 'used' }], '2027-05-01');
    expect(await db.items.get('i-1')).toMatchObject({ status: 'in_stock', condition: 'used' });
    expect((await db.assignments.listForEmployee('e-1'))[0]).toMatchObject({ itemId: 'i-1', returnedOn: '2027-05-01', conditionIn: 'used' });
  });

  it('deletes a document in any status into Recovery, its items handled as when it is cancelled, and restores it', async () => {
    const ack = await giveSigned('e-1', ['i-1']);
    await db.custody.remove(ack.id);
    expect(await state('i-1')).toBe('in_stock');
    expect(await db.custody.get(ack.id)).toBeNull();
    expect(await db.custody.list('co-1')).toEqual([]);
    expect((await db.trash.list()).map((t) => [t.kind, t.label, t.detail])).toEqual([['document', 'NUKHBAWI-2027-0001', 'Sara']]);
    expect((await give('e-2', ['i-2'])).number).toBe('NUKHBAWI-2027-0002');

    await db.trash.restore('document', ack.id);
    expect(await db.custody.get(ack.id)).toMatchObject({ status: 'void', number: 'NUKHBAWI-2027-0001' });
    expect(await db.trash.list()).toEqual([]);
    expect(await state('i-1')).toBe('in_stock');
  });

  it('keeps a deleted company document in Recovery, and restores it unless a newer one took its place', async () => {
    const file = (name: string) => new File(['x'], name, { type: 'application/pdf' });
    await db.companyDocuments.upload('co-1', 'vat_certificate', file('vat.pdf'));
    await db.companyDocuments.remove('co-1', 'vat_certificate');
    expect(await db.companyDocuments.list()).toEqual([]);
    const [entry] = await db.trash.list();
    expect(entry).toMatchObject({ kind: 'company_document', detail: 'vat.pdf' });
    await db.trash.restore('company_document', entry!.id);
    expect((await db.companyDocuments.list()).map((d) => d.fileName)).toEqual(['vat.pdf']);

    await db.companyDocuments.remove('co-1', 'vat_certificate');
    await db.companyDocuments.upload('co-1', 'vat_certificate', file('vat-new.pdf'));
    const [again] = await db.trash.list();
    await expect(db.trash.restore('company_document', again!.id)).rejects.toThrow(/newer document of this kind/);
  });

  it('shows the unsigned documents of the imported data, and the old numbers, to the owner account only', async () => {
    const imported = await db.imports.legacyDocument({
      companyId: 'co-1', employeeNumber: 'ZZE0002', issuedOn: '2026-10-01', signed: false, sourceFile: null, file: null,
      items: [{ input: { kind: 'device', category: '', name: 'Imported laptop', brand: '', model: '', serial: 'ZZIMP1', specs: '', condition: 'used', rating: '', color: '', notes: '' }, ackCondition: 'used', ordinal: 1 }],
    });
    const waiting = await give('e-1', ['i-1']);
    const done = await giveSigned('e-3', ['i-3']);
    const read = async () => (await db.custody.list('co-1')).map((f) => f.id).sort();
    expect(await read()).toEqual([waiting.id, done.id].sort());
    expect(await db.custody.get(imported.formId)).toBeNull();
    expect(await db.custody.oldNumbers()).toEqual({});

    await db.auth.signIn(OWNER, 'secret12');
    expect(await read()).toEqual([imported.formId, waiting.id, done.id].sort());
    await db.auth.setDemoRole!('viewer');
    expect(await read()).toEqual([waiting.id, done.id].sort());
    expect(await db.custody.oldNumbers()).toEqual({});
  });
});
