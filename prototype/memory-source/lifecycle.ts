import type { CreateCustodyInput, TakeBackLine } from '@/data/source';
import type { Assignment, Condition, CustodyForm, DocumentKind, Employee, Item, LineStatus, LinkSource, ReturnDestination } from '@/data/types';
import { acknowledgementKindOn, isAcknowledgementKind, oldFormLimit } from '@/lib/derive';
import { ackConditionOf, itemLabel } from '@/lib/format';
import { dateParts, formatDate, today } from '@/lib/dates';
import { serialKey } from '@/lib/serials';
import { MemoryStore, nowIso, uid } from './store';

const PENDING = new Set(['draft', 'generated']);
const isPending = (f: CustodyForm) => PENDING.has(f.status);

export function newForm(store: MemoryStore, fields: Pick<CustodyForm, 'companyId' | 'employeeId' | 'kind' | 'issuedOn' | 'notes'> & Partial<CustodyForm>): CustodyForm {
  const employee = fields.employeeId ? store.employee(fields.employeeId) : null;
  const form: CustodyForm = {
    id: uid(), number: store.nextDocumentNumber(fields.companyId, fields.kind, fields.issuedOn), cancelledNumber: null, status: 'draft', origin: 'generated', employeeName: employee?.name ?? '',
    generatedPath: null, signedPath: null, signedOn: null, needsReview: false, intake: null, linkedFormId: null, supersededByFormId: null, fromCompanyId: null,
    sourceFile: null, fromImport: false, imported: false,
    createdAt: nowIso(), updatedAt: nowIso(), ...fields, notes: fields.notes.trim(),
  };
  store.custodyForms.unshift(form);
  store.log({ action: 'created', entityType: 'custody_form', entityId: form.id, entityLabel: form.number, companyId: form.companyId, employeeId: form.employeeId });
  return form;
}

export function addLine(store: MemoryStore, form: CustodyForm, item: Item, linkSource: LinkSource, lineStatus: LineStatus, condition = ackConditionOf(item.condition), chosenCondition: Condition | null = null): void {
  store.custodyItems.push({ custodyFormId: form.id, itemId: item.id, linkSource, condition, lineStatus, chosenCondition, releasedOn: null, releasedByFormId: null });
  if (!isAcknowledgementKind(form.kind)) return;
  store.log({
    action: linkSource === 'auto_serial' || linkSource === 'auto_created' ? 'auto_linked' : 'custody_item_linked',
    entityType: 'custody_form', entityId: form.id, entityLabel: form.number, companyId: form.companyId, employeeId: form.employeeId,
    source: linkSource === 'auto_serial' || linkSource === 'auto_created' ? 'system' : 'user',
    details: { item_id: item.id, item: item.serial ? `${item.name} (${item.serial})` : item.name, link_source: linkSource },
  });
}

function setStatus(store: MemoryStore, form: CustodyForm, patch: Partial<CustodyForm>): CustodyForm {
  const freed = patch.status === 'void' && isPending(form) && form.number !== 'N/A' ? { number: 'N/A', cancelledNumber: form.number } : {};
  const after = { ...form, ...patch, ...freed, updatedAt: nowIso() };
  store.replaceForm(after);
  if (patch.status && patch.status !== form.status) {
    store.log({
      action: `custody_${patch.status}`, entityType: 'custody_form', entityId: form.id, entityLabel: form.number, companyId: form.companyId,
      employeeId: form.employeeId, changes: { status: { from: form.status, to: patch.status } },
    });
  }
  return after;
}

const held = (store: MemoryStore, employeeId: string): Item[] =>
  store.assignments.filter((a) => a.employeeId === employeeId && a.returnedOn === null).map((a) => store.item(a.itemId));

const pendingCompanyTransfer = (store: MemoryStore, employeeId: string): CustodyForm | undefined =>
  store.custodyForms.find((f) => f.employeeId === employeeId && f.fromCompanyId !== null && isPending(f));

export function employeeIsBusy(store: MemoryStore, employeeId: string): boolean {
  return held(store, employeeId).length > 0
    || store.custodyForms.some((f) => f.employeeId === employeeId && isPending(f) && store.linesOf(f.id).some((l) => l.lineStatus !== 'released'));
}

function assertNoMaintenance(store: MemoryStore, employeeId: string, action: string): void {
  if (held(store, employeeId).some((it) => it.status === 'maintenance' || it.status === 'temporary')) {
    throw new Error(`Cannot ${action} while a device of this employee is in maintenance or a temporary device is with them. Settle it on the Maintenance page first.`);
  }
}

function assertNoPending(store: MemoryStore, employeeId: string, action: string): void {
  const items = held(store, employeeId);
  if (items.some((it) => it.status === 'on_hold')) throw new Error(`Cannot ${action} while an acknowledgement is awaiting its signed copy. Upload it or cancel it first.`);
  if (items.some((it) => it.status === 'pending_return')) throw new Error(`Cannot ${action} while a return is pending. Upload its signed copy or cancel it first.`);
  if (pendingCompanyTransfer(store, employeeId)) throw new Error(`Cannot ${action} while a company transfer is pending. Upload its signed copy or cancel it first.`);
}

function activeEmployee(store: MemoryStore, id: string, verb: string): Employee {
  const emp = store.employee(id);
  if (emp.status !== 'active') throw new Error(`Cannot ${verb} for an employee who has left`);
  return emp;
}

function assertFitsForm(issuedOn: string, items: number): void {
  const reason = oldFormLimit(issuedOn, items);
  if (reason) throw new Error(reason);
}

export function createAcknowledgement(store: MemoryStore, input: CreateCustodyInput): CustodyForm {
  const kind = acknowledgementKindOn(input.issuedOn);
  if (!input.items.length) throw new Error('Pick at least one item');
  assertFitsForm(input.issuedOn, input.items.length);
  const emp = activeEmployee(store, input.employeeId, 'create an acknowledgement');
  const items = input.items.map((line) => store.item(line.itemId));
  const heldAlready = items.filter((it) => it.status === 'assigned').length;
  if (heldAlready > 0 && heldAlready < items.length) throw new Error('Items the employee already holds get an acknowledgement of their own, separate from a hand-over');
  if (!heldAlready) assertNoPending(store, emp.id, 'create an acknowledgement');
  const theirs = (it: Item) => {
    const open = store.openAssignment(it.id);
    return open?.employeeId === emp.id && (it.status === 'temporary' || (it.status === 'assigned' && open.custodyFormId === null));
  };
  const bad = items.filter((it) => !theirs(it) && (it.status !== 'in_stock' || (it.companyId === null && it.supplierId === null)));
  if (bad.length) throw new Error(`Not in stock, or without a company: ${bad.map((it) => it.name).join(', ')}`);
  const taken = items.filter((it) => it.companyId !== emp.companyId && serialKey(it.serial) !== null
    && store.items.some((own) => own.companyId === emp.companyId && serialKey(own.serial) === serialKey(it.serial)));
  if (taken.length) throw new Error(`The company of the employee already has an item with the same serial number: ${taken.map((it) => it.name).join(', ')}`);
  const form = newForm(store, { companyId: emp.companyId, employeeId: emp.id, kind, issuedOn: input.issuedOn, notes: input.notes, fromImport: heldAlready > 0 });
  input.items.forEach((line, i) => addLine(store, form, items[i]!, 'manual', 'live', line.condition));
  for (const it of items) {
    const open = store.openAssignment(it.id);
    if (open) store.assignments = store.assignments.map((a) => (a.id === open.id ? { ...a, custodyFormId: form.id } : a));
    else store.openAssignmentFor(it.id, emp, input.issuedOn, form.id);
    if (!form.fromImport) store.setItemState(it.id, 'on_hold', emp, form.number);
  }
  return form;
}

export function linkIntakeItem(store: MemoryStore, form: CustodyForm, item: Item, linkSource: LinkSource): void {
  const emp = store.employee(form.employeeId ?? '');
  if (item.companyId !== emp.companyId) throw new Error(`Item ${item.name} belongs to another company`);
  if (item.status !== 'in_stock' && item.status !== 'assigned') throw new Error(`Item ${item.name} is not free: it is ${item.status.replace('_', ' ')}`);
  const open = store.openAssignment(item.id);
  if (open && open.employeeId !== emp.id) throw new Error(`Item ${item.name} is held by another employee`);
  if (store.liveAckLine(item.id)) throw new Error(`Item ${item.name} is already on an open acknowledgement`);
  addLine(store, form, item, linkSource, 'live');
  if (open) store.assignments = store.assignments.map((a) => (a.id === open.id ? { ...a, custodyFormId: form.id } : a));
  else store.openAssignmentFor(item.id, emp, form.issuedOn, form.id);
  const state = form.status === 'signed' ? 'assigned' : 'on_hold';
  if (item.status !== state) store.setItemState(item.id, state, emp, form.number);
}

export function createReturn(
  store: MemoryStore, employeeId: string, itemIds: string[], issuedOn: string, notes: string, kind: Extract<DocumentKind, 'return' | 'clearance'>,
  conditions?: Record<string, Condition>,
): CustodyForm {
  const emp = activeEmployee(store, employeeId, `generate a ${kind}`);
  if (pendingCompanyTransfer(store, emp.id)) throw new Error('A company transfer is pending for this employee. Upload its signed copy or cancel it first.');
  let ids = itemIds;
  if (kind === 'clearance') {
    assertNoPending(store, emp.id, 'generate a clearance');
    assertNoMaintenance(store, emp.id, 'generate a clearance');
    ids = held(store, emp.id).map((it) => it.id);
    if (!ids.length) throw new Error('This employee holds nothing: no clearance is needed');
  } else if (!ids.length) {
    throw new Error('Pick at least one item');
  }
  const items = ids.map((id) => store.item(id));
  const bad = items.filter((it) => it.status !== 'assigned' || store.openAssignment(it.id)?.employeeId !== emp.id);
  if (bad.length) throw new Error(`Only items assigned to this employee can be returned: ${bad.map((it) => it.name).join(', ')}`);
  if (conditions) {
    const unset = items.filter((it) => (conditions[it.id] !== 'new' && conditions[it.id] !== 'used') || (conditions[it.id] === 'new' && it.condition !== 'new'));
    if (unset.length) throw new Error(`Choose the condition each item comes back in (a Used item cannot come back New): ${unset.map((it) => it.name).join(', ')}`);
  }
  const form = newForm(store, { companyId: emp.companyId, employeeId: emp.id, kind, issuedOn, notes });
  for (const it of items) {
    addLine(store, form, it, 'manual', 'live', undefined, conditions?.[it.id] ?? null);
    store.setItemState(it.id, 'pending_return', emp, form.number);
  }
  return form;
}

export function createTransfer(store: MemoryStore, itemIds: string[], toEmployeeId: string, issuedOn: string, notes: string): CustodyForm {
  if (!itemIds.length) throw new Error('Pick at least one item');
  assertFitsForm(issuedOn, itemIds.length);
  const toEmp = activeEmployee(store, toEmployeeId, 'transfer items');
  const holders = new Set(itemIds.map((id) => store.openAssignment(id)?.employeeId ?? null));
  if (holders.has(null)) throw new Error('These items are not assigned to anyone');
  if (holders.size > 1) throw new Error('Transfer items of one employee at a time');
  const [holder] = holders;
  if (holder === toEmp.id) throw new Error('The items are already with this employee');
  if (itemIds.some((id) => store.item(id).companyId !== toEmp.companyId)) throw new Error('Items move to another company through a company transfer');
  if (itemIds.some((id) => store.item(id).status !== 'assigned')) throw new Error('Only assigned items can be transferred');
  const from = store.employee(holder!);
  const ack = newForm(store, { companyId: toEmp.companyId, employeeId: toEmp.id, kind: acknowledgementKindOn(issuedOn), issuedOn, notes });
  for (const id of itemIds) {
    store.releaseAckLine(id, issuedOn, null);
    store.settleCondition(id, issuedOn);
    store.closeAssignment(id, issuedOn, 'transfer');
    addLine(store, ack, store.item(id), 'manual', 'live');
    store.openAssignmentFor(id, toEmp, issuedOn, ack.id);
    const it = store.item(id);
    store.log({ action: 'transferred', entityType: 'item', entityId: it.id, entityLabel: it.serial ? `${it.name} ${it.serial}` : it.name, companyId: it.companyId, employeeId: toEmp.id, details: { from_employee: from.name, employee: toEmp.name, document: ack.number } });
    store.setItemState(id, 'on_hold', toEmp, ack.number);
  }
  voidEmptyAcknowledgements(store, from.id);
  return store.form(ack.id);
}

export function createCompanyTransfer(store: MemoryStore, employeeId: string, toCompanyId: string, issuedOn: string, notes: string): CustodyForm {
  const emp = activeEmployee(store, employeeId, 'transfer');
  if (toCompanyId === emp.companyId) throw new Error('Choose a different company');
  store.company(toCompanyId);
  assertNoPending(store, emp.id, 'transfer to another company');
  assertNoMaintenance(store, emp.id, 'transfer to another company');
  const items = held(store, emp.id);
  if (!items.length) throw new Error('This employee holds no assigned items');
  assertFitsForm(issuedOn, items.length);
  const form = newForm(store, { companyId: toCompanyId, employeeId: emp.id, kind: acknowledgementKindOn(issuedOn), issuedOn, notes, fromCompanyId: emp.companyId });
  for (const it of items) addLine(store, form, it, 'manual', 'waiting');
  return form;
}

function applyCompanyTransfer(store: MemoryStore, form: CustodyForm, emp: Employee, on: string): void {
  for (const line of store.linesOf(form.id).filter((l) => l.lineStatus === 'waiting')) {
    const old = store.releaseAckLine(line.itemId, on, form.id);
    if (old) store.replaceForm({ ...store.form(old.custodyFormId), supersededByFormId: form.id, updatedAt: nowIso() });
    store.closeAssignment(line.itemId, on, 'transfer');
    store.replaceItem({ ...store.item(line.itemId), companyId: form.companyId, updatedAt: nowIso() });
    store.openAssignmentFor(line.itemId, emp, on, form.id);
    store.setLine(form.id, line.itemId, { lineStatus: 'live' });
    store.logCompanyMove(line.itemId, emp, form.number, form.fromCompanyId, form.companyId);
  }
  store.replaceEmployee({ ...store.employee(emp.id), companyId: form.companyId, updatedAt: nowIso() });
}

export function voidEmptyAcknowledgements(store: MemoryStore, employeeId: string): void {
  for (const f of store.custodyForms.filter((x) => x.employeeId === employeeId && isPending(x) && isAcknowledgementKind(x.kind))) {
    if (!store.linesOf(f.id).some((l) => l.lineStatus !== 'released')) setStatus(store, f, { status: 'void' });
  }
}

export function signDocument(store: MemoryStore, formId: string, path: string, signedOn: string): CustodyForm {
  let form = store.form(formId);
  if (form.status === 'signed') throw new Error(`The signed copy of ${form.number} is already uploaded`);
  if (form.status === 'void') throw new Error(`${form.number} was cancelled`);
  if (signedOn < form.issuedOn) throw new Error(`The signature date cannot be earlier than the issue date of ${form.number} (${formatDate(form.issuedOn)})`);
  const emp = store.employees.find((e) => e.id === form.employeeId);
  if (!emp) throw new Error('The employee of this document no longer exists');
  const linked = form.linkedFormId ? store.form(form.linkedFormId) : null;
  if (isAcknowledgementKind(form.kind) && linked && linked.status !== 'signed') throw new Error(`Upload the signed return ${linked.number} before the acknowledgement`);

  form = setStatus(store, form, { status: 'signed', signedPath: path, signedOn });

  if (isAcknowledgementKind(form.kind) && form.fromCompanyId) {
    applyCompanyTransfer(store, form, emp, signedOn);
  } else if (isAcknowledgementKind(form.kind)) {
    for (const line of store.linesOf(form.id).filter((l) => l.lineStatus === 'live')) {
      const it = store.item(line.itemId);
      if (it.companyId !== form.companyId) {
        store.replaceItem({ ...it, companyId: form.companyId, updatedAt: nowIso() });
        store.logCompanyMove(it.id, emp, form.number, it.companyId, form.companyId, 'acknowledgement');
      }
      store.setItemState(line.itemId, 'assigned', emp, form.number);
    }
  } else {
    const reason = linked ? 'transfer' : form.kind === 'clearance' ? 'clearance' : 'manual';
    for (const line of store.linesOf(form.id).filter((l) => l.lineStatus === 'live')) {
      store.releaseAckLine(line.itemId, signedOn, form.id);
      if (line.chosenCondition) store.replaceItem({ ...store.item(line.itemId), condition: line.chosenCondition, updatedAt: nowIso() });
      else store.settleCondition(line.itemId, signedOn);
      store.closeAssignment(line.itemId, signedOn, reason);
      store.setLine(form.id, line.itemId, { lineStatus: 'released', releasedOn: signedOn, releasedByFormId: form.id });
      if (linked) {
        const next = store.employee(linked.employeeId ?? '');
        store.openAssignmentFor(line.itemId, next, signedOn, linked.id);
        store.setLine(linked.id, line.itemId, { lineStatus: 'live' });
        store.setItemState(line.itemId, 'on_hold', next, linked.number);
      } else {
        store.setItemState(line.itemId, 'in_stock', emp, form.number);
      }
    }
    if (form.kind === 'clearance') {
      store.replaceEmployee({ ...emp, status: 'left', leftOn: signedOn, updatedAt: nowIso() });
      store.log({ action: 'employee_left', entityType: 'employee', entityId: emp.id, entityLabel: emp.name, companyId: emp.companyId, employeeId: emp.id, changes: { status: { from: 'active', to: 'left' }, leftOn: { from: null, to: signedOn } } });
    }
  }
  return store.form(form.id);
}

function previousHolder(store: MemoryStore, itemId: string, form: CustodyForm): { record: Assignment; employee: Employee } {
  const it = store.item(itemId);
  const since = store.openAssignment(itemId)?.assignedOn;
  const [record] = store.assignments.filter((a) => a.itemId === itemId && a.returnedOn !== null && a.custodyFormId !== form.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  if (!record || record.returnReason !== 'transfer' || record.returnedOn !== since) throw new Error(`${it.name} did not come from a transfer: it can only go back to stock`);
  const employee = store.employees.find((e) => e.id === record.employeeId);
  if (!employee || employee.status !== 'active') throw new Error(`The previous holder of ${it.name} is inactive or deleted: it can only go back to stock`);
  return { record, employee };
}

function giveBackToPrevious(store: MemoryStore, itemId: string, form: CustodyForm, { record, employee }: { record: Assignment; employee: Employee }): void {
  const old = store.custodyForms.find((f) => f.id === record.custodyFormId && f.status !== 'void');
  store.assignments = store.assignments.map((a) => (a.id === record.id ? { ...a, returnedOn: null, returnReason: null, conditionIn: null, custodyFormId: old?.id ?? null } : a));
  if (old) store.setLine(old.id, itemId, { lineStatus: 'live', releasedOn: null, releasedByFormId: null });
  store.setItemState(itemId, 'assigned', employee, form.number);
  const it = store.item(itemId);
  store.log({
    action: 'returned_to_holder', entityType: 'item', entityId: it.id, entityLabel: itemLabel(it), companyId: it.companyId, employeeId: employee.id,
    details: { employee: employee.name, from_employee: form.employeeName, document: form.number },
  });
}

function undoSigned(store: MemoryStore, form: CustodyForm): () => void {
  if (form.fromCompanyId) throw new Error('The signed copy of a company transfer cannot be removed or cancelled: the employee and the items have already moved to the new company.');
  if (form.linkedFormId) throw new Error('This document is one half of a transfer made with a return form: its signed copy cannot be removed or cancelled.');
  const movedOn = (name: string, state: string) => new Error(`${name} has moved on since the signed copy was uploaded (it is ${state}). Settle it first.`);
  const stateOf = (it: Item | undefined) => (it ? it.status.replace('_', ' ') : 'deleted');
  const who = { id: form.employeeId, name: form.employeeName };

  if (isAcknowledgementKind(form.kind)) {
    if (form.supersededByFormId) throw new Error('This acknowledgement was replaced by a company transfer: its signed copy cannot be removed or cancelled.');
    const lines = store.linesOf(form.id).filter((l) => l.lineStatus === 'live');
    for (const line of lines) {
      const it = store.items.find((x) => x.id === line.itemId);
      if (!it || it.status !== 'assigned') throw movedOn(it?.name ?? 'An item', stateOf(it));
    }
    return () => { if (!form.fromImport) for (const line of lines) store.setItemState(line.itemId, 'on_hold', who, form.number); };
  }

  const emp = store.employees.find((e) => e.id === form.employeeId);
  if (!emp) throw new Error('The employee of this document no longer exists');
  if (form.kind !== 'clearance' && emp.status !== 'active') throw new Error(`${emp.name} is inactive: the items cannot go back to them`);
  const back = store.linesOf(form.id).filter((l) => l.releasedByFormId === form.id).map((line) => {
    const it = store.items.find((x) => x.id === line.itemId);
    if (!it || it.status !== 'in_stock' || it.companyId !== form.companyId) throw movedOn(it?.name ?? 'An item', it && it.status === 'in_stock' ? 'in another stock' : stateOf(it));
    const [record] = store.assignments.filter((a) => a.itemId === it.id && a.employeeId === emp.id && a.returnedOn === form.signedOn && (a.returnReason === 'manual' || a.returnReason === 'clearance'))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    if (!record) throw new Error(`The record of who held ${it.name} was not found`);
    return { itemId: it.id, record };
  });
  return () => {
    if (form.kind === 'clearance' && emp.status === 'left') {
      store.replaceEmployee({ ...emp, status: 'active', leftOn: null, updatedAt: nowIso() });
      store.log({ action: 'employee_reactivated', entityType: 'employee', entityId: emp.id, entityLabel: emp.name, companyId: emp.companyId, employeeId: emp.id, changes: { status: { from: 'left', to: 'active' }, leftOn: { from: emp.leftOn, to: null } } });
    }
    const stands = (formId: string | null) => store.custodyForms.some((f) => f.id === formId && f.status !== 'void');
    for (const { itemId, record } of back) {
      store.assignments = store.assignments.map((a) => (a.id === record.id
        ? { ...a, returnedOn: null, returnReason: null, conditionIn: null, custodyFormId: stands(a.custodyFormId) ? a.custodyFormId : null } : a));
      store.custodyItems = store.custodyItems.map((l) => (l.itemId === itemId && l.releasedByFormId === form.id && (l.custodyFormId === form.id || stands(l.custodyFormId))
        ? { ...l, lineStatus: 'live', releasedOn: null, releasedByFormId: null } : l));
      store.setItemState(itemId, 'pending_return', emp, form.number);
    }
  };
}

export function unsignDocument(store: MemoryStore, formId: string): CustodyForm {
  const form = store.form(formId);
  if (form.status !== 'signed') throw new Error('This document has no signed copy');
  undoSigned(store, form)();
  if (form.signedPath) store.files.delete(form.signedPath);
  const after = store.replaceForm({ ...store.form(formId), status: form.generatedPath ? 'generated' : 'draft', signedPath: null, signedOn: null, updatedAt: nowIso() });
  store.log({ action: 'signed_copy_removed', entityType: 'custody_form', entityId: form.id, entityLabel: form.number, companyId: form.companyId, employeeId: form.employeeId });
  return after;
}

export function cancelDocument(store: MemoryStore, formId: string, destinations: Record<string, ReturnDestination> = {}): CustodyForm {
  const form = store.form(formId);
  if (form.status === 'void') return form;
  const linked = form.linkedFormId ? store.form(form.linkedFormId) : null;
  const on = today();
  const who = { id: form.employeeId, name: form.employeeName };
  const plain = isAcknowledgementKind(form.kind) && !form.fromCompanyId && !form.fromImport && !(linked && linked.status !== 'signed');
  const undo = form.status === 'signed' ? undoSigned(store, form) : null;
  const previous = new Map(plain
    ? store.linesOf(form.id).filter((l) => l.lineStatus === 'live' && destinations[l.itemId] === 'previous').map((l) => [l.itemId, previousHolder(store, l.itemId, form)] as const)
    : []);
  undo?.();

  if (isAcknowledgementKind(form.kind) && form.fromCompanyId) {
    store.releaseLines(form.id, on, null);
  } else if (isAcknowledgementKind(form.kind)) {
    if (form.fromImport) {
      const mine = new Set(store.linesOf(form.id).filter((l) => l.lineStatus === 'live').map((l) => l.itemId));
      store.assignments = store.assignments.map((a) => (a.returnedOn === null && mine.has(a.itemId) ? { ...a, custodyFormId: null } : a));
      store.releaseLines(form.id, on, null);
    } else if (linked && linked.status !== 'signed') {
      store.releaseLines(form.id, on, null);
      cancelDocument(store, linked.id);
    } else {
      for (const line of store.linesOf(form.id).filter((l) => l.lineStatus === 'live')) {
        store.closeAssignment(line.itemId, on, 'cancelled');
        store.setLine(form.id, line.itemId, { lineStatus: 'released', releasedOn: on });
        const holder = previous.get(line.itemId);
        if (holder) giveBackToPrevious(store, line.itemId, form, holder);
        else store.setItemState(line.itemId, 'in_stock', who, form.number);
      }
    }
  } else {
    for (const line of store.linesOf(form.id).filter((l) => l.lineStatus === 'live')) {
      store.setLine(form.id, line.itemId, { lineStatus: 'released', releasedOn: on });
      store.setItemState(line.itemId, 'assigned', who, form.number);
    }
    if (linked && isPending(linked)) {
      store.releaseLines(linked.id, on, null);
      setStatus(store, linked, { status: 'void' });
    }
  }
  return setStatus(store, store.form(form.id), { status: 'void' });
}

function releaseEmployee(store: MemoryStore, emp: Employee, on: string, reason: 'employee_left' | 'admin_delete'): void {
  for (const f of store.custodyForms.filter((x) => x.employeeId === emp.id && isPending(x))) {
    store.releaseLines(f.id, on, null);
    setStatus(store, f, { status: 'void' });
    if (f.linkedFormId) {
      const other = store.form(f.linkedFormId);
      store.releaseLines(other.id, on, null);
      if (isPending(other)) setStatus(store, other, { status: 'void' });
    }
  }
  for (const it of held(store, emp.id)) {
    store.releaseAckLine(it.id, on, null);
    store.settleCondition(it.id, on);
    store.closeAssignment(it.id, on, reason);
    if (it.status !== 'maintenance') store.setItemState(it.id, 'in_stock', emp, null, reason === 'admin_delete');
  }
}

export function deactivateEmployee(store: MemoryStore, employeeId: string, on: string): Employee {
  const emp = store.employee(employeeId);
  if (emp.status === 'left') throw new Error('This employee is already inactive');
  releaseEmployee(store, emp, on, 'employee_left');
  store.replaceEmployee({ ...emp, status: 'left', leftOn: on, updatedAt: nowIso() });
  store.log({ action: 'employee_left', entityType: 'employee', entityId: emp.id, entityLabel: emp.name, companyId: emp.companyId, employeeId: emp.id, changes: { status: { from: 'active', to: 'left' }, leftOn: { from: null, to: on } } });
  return store.employee(emp.id);
}

export function deleteEmployee(store: MemoryStore, employeeId: string): void {
  const emp = store.employee(employeeId);
  releaseEmployee(store, emp, today(), 'admin_delete');
  store.employees = store.employees.filter((e) => e.id !== emp.id);
  store.trash.unshift({ kind: 'employee', id: emp.id, label: emp.name, detail: emp.employeeNumber, companyId: emp.companyId, deletedAt: nowIso(), record: emp });
  store.log({ action: 'trashed', entityType: 'employee', entityId: emp.id, entityLabel: emp.name, companyId: emp.companyId, employeeId: emp.id });
}

export function takeBackItems(store: MemoryStore, lines: TakeBackLine[], on: string): void {
  if (!lines.length) throw new Error('Pick at least one item');
  for (const { itemId, condition } of lines) {
    const it = store.item(itemId);
    if (!store.openAssignment(itemId)) throw new Error(`${it.name} is not held by anyone`);
    if (it.status === 'pending_return') throw new Error(`A return form is pending for ${it.name}. Upload its signed copy or cancel it first.`);
    if (it.status !== 'assigned' && it.status !== 'on_hold') throw new Error(`${it.name} is ${it.status.replace('_', ' ')} and cannot be taken back here`);
    if (condition !== 'new' && condition !== 'used') throw new Error(`Choose the condition ${it.name} comes back in`);
    if (condition === 'new' && it.condition !== 'new') throw new Error(`${it.name} is Used: it cannot come back New`);
  }
  for (const { itemId: id, condition } of lines) {
    const it = store.item(id);
    const open = store.openAssignment(id)!;
    store.releaseAckLine(id, on, null);
    if (it.condition !== condition) store.replaceItem({ ...it, condition, updatedAt: nowIso() });
    store.closeAssignment(id, on, 'manual');
    store.setItemState(id, 'in_stock', { id: open.employeeId, name: open.employeeName }, null);
    if (open.employeeId) voidEmptyAcknowledgements(store, open.employeeId);
  }
}

export function trashDocument(store: MemoryStore, formId: string, destinations?: Record<string, ReturnDestination>): void {
  const form = cancelDocument(store, formId, destinations);
  store.custodyForms = store.custodyForms.filter((f) => f.id !== form.id);
  store.trash.unshift({
    kind: 'document', id: form.id, label: form.number !== 'N/A' ? form.number : form.cancelledNumber ?? dateParts(form.issuedOn).dmy, detail: form.employeeName,
    companyId: form.companyId, deletedAt: nowIso(), record: form,
  });
  store.log({ action: 'trashed', entityType: 'custody_form', entityId: form.id, entityLabel: form.cancelledNumber ?? form.number, companyId: form.companyId, employeeId: form.employeeId });
}

export function forgetEmployee(store: MemoryStore, employeeId: string): void {
  store.employees = store.employees.filter((e) => e.id !== employeeId);
  store.custodyForms = store.custodyForms.map((f) => (f.employeeId === employeeId ? { ...f, employeeId: null } : f));
  store.assignments = store.assignments.map((a) => (a.employeeId === employeeId ? { ...a, employeeId: null } : a));
  store.maintenance = store.maintenance.map((c) => (c.employeeId === employeeId ? { ...c, employeeId: null } : c));
}

export function returnToUnpaidStock(store: MemoryStore, itemId: string): Item {
  const it = store.item(itemId);
  if (it.supplierId === null) throw new Error(`Item ${it.name} did not come from Unpaid stock`);
  if (it.companyId === null) throw new Error(`Item ${it.name} is already in Unpaid stock`);
  if (it.status !== 'in_stock') throw new Error('Only an item in stock can go back to Unpaid stock');
  const dmy = (iso: string) => dateParts(iso).dmy;
  const last = store.assignments
    .filter((a) => a.itemId === it.id && a.returnedOn !== null && a.returnReason !== 'cancelled')
    .sort((a, b) => b.assignedOn.localeCompare(a.assignedOn) || b.createdAt.localeCompare(a.createdAt))[0];
  const held = last?.returnedOn ? `, held by ${last.employeeName} from ${dmy(last.assignedOn)} to ${dmy(last.returnedOn)}` : '';
  const note = `Back in Unpaid stock on ${dmy(today())}: it went to ${store.company(it.companyId).name}${held}, and came back.`;
  store.replaceItem({ ...it, companyId: null, condition: 'new', notes: [it.notes, note].filter(Boolean).join('\n'), updatedAt: nowIso() });
  store.logCompanyMove(it.id, last ? { id: last.employeeId, name: last.employeeName } : null, null, it.companyId, null, 'back_to_unpaid_stock');
  return store.item(itemId);
}

export function retireItem(store: MemoryStore, itemId: string, retired: boolean): Item {
  const it = store.item(itemId);
  if (retired && it.status !== 'in_stock') throw new Error('Only items in stock can be retired');
  if (!retired && it.status !== 'retired') throw new Error(`Item ${it.name} is not retired`);
  store.setItemState(it.id, retired ? 'retired' : 'in_stock', null, null);
  return store.item(itemId);
}
