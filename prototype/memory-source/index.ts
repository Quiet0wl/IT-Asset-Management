import type { DataSource } from '@/data/source';
import type {
  ActivityEntry, Company, CompanyDocument, CustodyForm, Employee, EmployeeInput, Item, ItemInput, ManagedUser, Role, Session, Supplier,
} from '@/data/types';
import { COMPANY_CODE, fetchBuiltinLogo, isBuiltinLogo } from '@/data/builtin-logo';
import { CURRENT_FORM_FROM, UNPAID_STOCK, inUnpaidStock } from '@/lib/derive';
import type { PermissionKey } from '@/lib/permissions';
import { itemLabel } from '@/lib/format';
import { serialKey } from '@/lib/serials';
import type { DemoRole } from '@/data/source';
import { MemoryStore, diff, nowIso, saveLanguages, uid, type MemorySeed } from './store';
import { createImports } from './imports';
import { syncFromDynamics } from './dynamics';
import { companyDocumentsApi, itDocumentsApi } from './company-documents';
import { permissionsApi } from './permissions';
import {
  approveRepair, backToStock, enterMaintenance, maintenanceCompaniesApi, markCameBack, moveToList, returnTemporary, saveInvoice, saveQuotation,
} from './maintenance';
import {
  cancelDocument, createAcknowledgement, createCompanyTransfer, createReturn, createTransfer, deactivateEmployee, deleteEmployee,
  forgetEmployee, linkIntakeItem, retireItem, returnToUnpaidStock, signDocument, takeBackItems, trashDocument, unsignDocument,
} from './lifecycle';

const PDF_TYPE = 'application/pdf';
const ALL_COMPANIES = ['imported', 'synced', 'sync_failed'];

const EMPLOYEE_KEYS: PermissionKey[] = [
  'employees.list', 'employees.departments', 'employees.inactive', 'employee.basic', 'employee.national_id', 'employee.contact',
  'employee.items', 'employee.documents', 'employee.actions', 'inventory.assigned', 'item.holders', 'acknowledgements', 'maintenance', 'reports.employees',
];
const DOCUMENT_KEYS: PermissionKey[] = ['acknowledgements', 'employee.documents', 'item.documents'];
const FORM_EDIT_KEYS: PermissionKey[] = [...DOCUMENT_KEYS, 'employee.actions', 'item.actions', 'inventory.stock', 'inventory.unpaid'];
const MAINTENANCE_READ_KEYS: PermissionKey[] = ['maintenance', 'item.maintenance', 'maintenance.spending'];
function userChangeCheck(store: MemoryStore) {
  return (userId: string | undefined, role: Role | undefined): void => {
    store.requireEdit('settings.users');
    const target = userId ? store.users.find((u) => u.id === userId) : undefined;
    if (store.role() !== 'admin' && (role === 'admin' || target?.role === 'admin')) throw new Error('You cannot do this.');
    if (target?.isOwner && !store.profile?.isOwner) throw new Error('You cannot do this.');
  };
}

const HELD: Item['status'][] = ['assigned', 'on_hold', 'pending_return', 'temporary'];

const DAY = 86_400_000;
const TRASH_DAYS = 30;

function displayNameFor(email: string): string {
  const local = email.split('@')[0] ?? email;
  return local.split(/[._-]/).filter(Boolean).map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join(' ') || email;
}

function trimEmployee(input: Partial<EmployeeInput>): Partial<Employee> {
  const out: Partial<Employee> = {};
  if (input.name !== undefined) out.name = input.name.trim();
  if (input.employeeNumber !== undefined) out.employeeNumber = input.employeeNumber.trim();
  if (input.email !== undefined) out.email = input.email.trim();
  if (input.phone !== undefined) out.phone = input.phone.trim();
  if (input.nationalId !== undefined) out.nationalId = input.nationalId.trim();
  if (input.department !== undefined) out.department = input.department.trim();
  if (input.position !== undefined) out.position = input.position.trim();
  if (input.positionAr !== undefined) out.positionAr = input.positionAr.trim();
  if (input.departmentNumber !== undefined) out.departmentNumber = input.departmentNumber.trim();
  if (input.job !== undefined) out.job = input.job.trim();
  if (input.managerName !== undefined) out.managerName = input.managerName.trim();
  if (input.managerNumber !== undefined) out.managerNumber = input.managerNumber.trim();
  if (input.joinedOn !== undefined) out.joinedOn = input.joinedOn || null;
  return out;
}

function trimItem(input: Partial<ItemInput>): Partial<Item> {
  const out: Partial<Item> = {};
  if (input.kind !== undefined) out.kind = input.kind;
  if (input.category !== undefined) out.category = input.category.trim();
  if (input.name !== undefined) out.name = input.name.trim();
  if (input.brand !== undefined) out.brand = input.brand.trim();
  if (input.model !== undefined) out.model = input.model.trim();
  if (input.serial !== undefined) out.serial = input.serial?.trim() || null;
  if (input.specs !== undefined) out.specs = input.specs.trim();
  if (input.condition !== undefined) out.condition = input.condition;
  if (input.rating !== undefined) out.rating = input.rating.trim();
  if (input.color !== undefined) out.color = input.color.trim();
  if (input.notes !== undefined) out.notes = input.notes.trim();
  if (input.supplierId !== undefined) out.supplierId = input.supplierId;
  return out;
}

const SESSION_KEY = 'nukhbawi:prototype-session';
const VISITOR_EMAIL = 'visitor@example.com';

function openProfile(store: MemoryStore, email: string, role: DemoRole): void {
  const listed = store.users.find((u) => u.email.toLowerCase() === email.toLowerCase());
  store.signIn(email, role === 'owner' ? 'admin' : role, listed?.displayName || displayNameFor(email), listed?.position ?? '', role === 'owner');
}

function restoreSession(store: MemoryStore): Session | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(SESSION_KEY) ?? 'null') as { email: string; role: DemoRole } | null;
    if (!saved) return null;
    openProfile(store, saved.email, saved.role);
    return { userId: `user-${saved.email}`, email: saved.email };
  } catch {
    return null;
  }
}

function saveSession(email: string, role: DemoRole): void {
  try { sessionStorage.setItem(SESSION_KEY, JSON.stringify({ email, role })); } catch { }
}

export function createMemorySource(seed: MemorySeed, store = new MemoryStore(seed)): DataSource {
  const requireUserChange = userChangeCheck(store);
  let session: Session | null = restoreSession(store);
  const listeners = new Set<(s: Session | null) => void>();
  const notify = () => listeners.forEach((cb) => cb(session));
  const objectUrls = new Map<string, string>();

  const assertSerialFree = (serial: string | null, ignoreId?: string) => {
    const key = serialKey(serial);
    if (!key) return;
    const place = (it: Item) => (it.companyId ? store.company(it.companyId).name : it.supplierId ? UNPAID_STOCK : 'the stock with no company');
    const clash = store.items.find((it) => it.id !== ignoreId && serialKey(it.serial) === key);
    if (clash) throw new Error(`Serial number ${serial} already belongs to ${clash.name} in ${place(clash)}.`);
    const deleted = store.trash.find((t) => t.kind === 'item' && t.id !== ignoreId && serialKey((t.record as Item).serial) === key)?.record as Item | undefined;
    if (deleted) throw new Error(`Serial number ${serial} already belongs to ${deleted.name} in ${place(deleted)} (deleted: it is in Settings, Recovery).`);
  };

  const assertEmployeeNumberFree = (companyId: string, employeeNumber: string | undefined, ignoreId?: string) => {
    if (!employeeNumber) return;
    const clash = store.employees.find((e) => e.id !== ignoreId && e.companyId === companyId && e.employeeNumber === employeeNumber);
    if (clash) throw new Error(`Employee number ${employeeNumber} already belongs to ${clash.name}.`);
  };

  const createItem = (companyId: string | null, input: ItemInput, source: Item['source']): Item => {
    const fields = trimItem(input);
    if (!fields.name) throw new Error('Name is required');
    if (fields.supplierId) {
      if (companyId) throw new Error('Only an item added to Unpaid stock has a supplier.');
      store.supplier(fields.supplierId);
      fields.condition = 'new';
    } else if (fields.condition === 'new') {
      throw new Error('Only an item in Unpaid stock is New.');
    }
    assertSerialFree(fields.serial ?? null);
    const item: Item = {
      id: uid(), companyId, supplierId: null, kind: input.kind, category: '', name: '', brand: '', model: '', serial: null, specs: '',
      condition: 'used', rating: '', color: '', status: 'in_stock', source, notes: '', createdAt: nowIso(), updatedAt: nowIso(), ...fields,
    };
    store.items.unshift(item);
    store.log({
      action: source === 'intake' ? 'auto_created' : 'created', entityType: 'item', entityId: item.id, entityLabel: itemLabel(item),
      companyId, source: source === 'intake' ? 'system' : 'user',
    });
    return item;
  };

  const updateItem = (id: string, patch: Partial<Item>): Item => {
    const before = store.item(id);
    if (patch.serial !== undefined && serialKey(patch.serial) !== serialKey(before.serial)) assertSerialFree(patch.serial, id);
    if (patch.supplierId !== undefined && (patch.supplierId === null) !== (before.supplierId === null)) throw new Error('An item enters Unpaid stock only when it is added, and keeps its supplier afterwards.');
    if (patch.supplierId) store.supplier(patch.supplierId);
    if (patch.condition === 'new' && before.condition !== 'new') throw new Error('An item becomes New again only by going back to Unpaid stock.');
    if (patch.condition !== undefined && patch.condition !== 'new' && inUnpaidStock(before)) throw new Error('An item in Unpaid stock is New.');
    const after: Item = { ...before, ...patch, updatedAt: nowIso() };
    store.replaceItem(after);
    const changes = diff(before, after);
    if (changes && Object.keys(changes).length) {
      store.log({
        action: before.kind !== after.kind ? 'kind_changed' : 'updated', entityType: 'item', entityId: id, entityLabel: itemLabel(after),
        companyId: after.companyId, changes,
      });
    }
    return after;
  };

  const updateEmployee = (id: string, patch: Partial<Employee>): Employee => {
    const before = store.employee(id);
    assertEmployeeNumberFree(before.companyId, patch.employeeNumber, id);
    const after: Employee = { ...before, ...patch, updatedAt: nowIso() };
    store.replaceEmployee(after);
    const changes = diff(before, after);
    const action = before.status !== 'left' && after.status === 'left' ? 'employee_left'
      : before.status === 'left' && after.status === 'active' ? 'employee_reactivated' : 'updated';
    if (changes && Object.keys(changes).length) {
      store.log({ action, entityType: 'employee', entityId: id, entityLabel: after.name, companyId: after.companyId, employeeId: id, changes });
    }
    return after;
  };

  const updateCompany = (id: string, patch: Partial<Company>): Company => {
    const before = store.company(id);
    const after: Company = { ...before, ...patch };
    store.replaceCompany(after);
    const changes = diff(before, after);
    if (changes && Object.keys(changes).length) {
      store.log({ action: 'updated', entityType: 'company', entityId: id, entityLabel: after.name, companyId: id, changes });
    }
    return after;
  };

  const updateForm = (id: string, patch: Partial<CustodyForm>): CustodyForm => {
    const before = store.form(id);
    const after: CustodyForm = { ...before, ...patch, updatedAt: nowIso() };
    store.replaceForm(after);
    const changes = diff(before, after);
    if (changes && Object.keys(changes).length) {
      store.log({
        action: before.status !== after.status ? `custody_${after.status}` : 'updated', entityType: 'custody_form', entityId: id,
        entityLabel: after.number, companyId: after.companyId, employeeId: after.employeeId, changes,
      });
    }
    return after;
  };

  const storeFile = (path: string, blob: Blob) => { store.files.set(path, blob); };
  const seesEmployees = () => store.sees(...EMPLOYEE_KEYS);
  const readableEmployees = (): Employee[] => (seesEmployees() ? store.employees.map((e) => store.seenEmployee(e)) : []);
  const itemVisible = (it: Item): boolean => (HELD.includes(it.status) ? store.sees('inventory.assigned', 'employee.items', 'item.holders')
    : it.status === 'maintenance' || it.status === 'damaged' ? store.sees('maintenance', 'item.maintenance')
      : inUnpaidStock(it) ? store.sees('inventory.unpaid') : store.sees('inventory.stock'));
  const readableItems = (): Item[] => store.items.filter(itemVisible).map((it) => store.seenItem(it));
  const assignmentVisible = (itemId: string): boolean => store.sees('inventory.assigned', 'employee.items', 'item.holders', 'maintenance', 'item.maintenance')
    || (store.sees('inventory.unpaid') && store.items.some((it) => it.id === itemId && inUnpaidStock(it)));
  const inTrash = () => store.trash.filter((t) => Date.now() - Date.parse(t.deletedAt) < TRASH_DAYS * DAY);
  const readableForms = (): CustodyForm[] => {
    if (!store.sees(...DOCUMENT_KEYS)) return [];
    if (store.profile?.isOwner) return store.custodyForms;
    return store.custodyForms.filter((f) => !(f.imported && f.fromImport && (f.status === 'draft' || f.status === 'generated') && f.issuedOn < CURRENT_FORM_FROM));
  };

  const changed = <T extends object>(before: T, patch: Partial<T>, keys: Array<keyof T>): boolean =>
    keys.some((key) => patch[key] !== undefined && JSON.stringify(patch[key]) !== JSON.stringify(before[key]));
  function assertEmployeeColumns(before: Employee, patch: Partial<Employee>): void {
    if (changed(before, patch, ['name', 'employeeNumber', 'department', 'departmentNumber', 'position', 'positionAr', 'job', 'managerName', 'managerNumber', 'joinedOn']) && !store.edits('employee.basic')) {
      throw new Error('You cannot change the basic data of an employee.');
    }
    if (changed(before, patch, ['nationalId']) && !store.edits('employee.national_id')) throw new Error('You cannot change the National ID.');
    if (changed(before, patch, ['phone', 'email']) && !store.edits('employee.contact')) throw new Error('You cannot change the phone or the email.');
  }
  function assertItemColumns(before: Item, patch: Partial<Item>): void {
    if (changed(before, patch, ['kind', 'category', 'name', 'brand', 'model', 'serial', 'specs', 'condition', 'rating', 'color']) && !store.edits('item.details')) {
      throw new Error('You cannot change the details of an item.');
    }
    if (changed(before, patch, ['notes']) && !store.edits('item.notes')) throw new Error('You cannot change the notes of an item.');
    if (changed(before, patch, ['supplierId']) && !(store.edits('inventory.unpaid') && inUnpaidStock(before) && patch.companyId === undefined)) throw new Error('You cannot change the supplier of an item.');
  }

  const readableCases = () => (store.sees(...MAINTENANCE_READ_KEYS) ? store.maintenance : []);
  const caseFile = (caseId: string): string => {
    const found = store.maintenance.find((c) => c.id === caseId);
    if (!found) throw new Error('Maintenance record not found');
    return `${found.companyId}/maintenance/${caseId}`;
  };

  const heldByEmployeeOf = (companyId: string, itemId: string): boolean => {
    const holder = store.openAssignment(itemId)?.employeeId;
    return Boolean(holder) && store.employees.some((e) => e.id === holder && e.companyId === companyId);
  };

  const supplierName = (name: string, ignoreId?: string): string => {
    const clean = name.trim();
    if (!clean) throw new Error('Enter the supplier name.');
    if (store.suppliers.some((s) => s.id !== ignoreId && s.name.toLowerCase() === clean.toLowerCase())) throw new Error('A supplier with this name already exists.');
    return clean;
  };

  return {
    mode: 'prototype',

    auth: {
      async getSession() { return session; },
      onChange(cb) { listeners.add(cb); return () => listeners.delete(cb); },
      async signIn(email, password) {
        const clean = email.trim();
        if (!clean || !password) throw new Error('Enter an email and a password.');
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) throw new Error('Enter a valid email address.');
        openProfile(store, clean, 'owner');
        session = { userId: `user-${clean}`, email: clean };
        saveSession(clean, 'owner');
        notify();
      },
      async setDemoRole(role) {
        session ??= { userId: `user-${VISITOR_EMAIL}`, email: VISITOR_EMAIL };
        openProfile(store, session.email, role);
        saveSession(session.email, role);
        notify();
      },
      async signOut() {
        session = null;
        store.profile = null;
        try { sessionStorage.removeItem(SESSION_KEY); } catch { }
        notify();
      },
      async getProfile() { return store.profile; },
      async setLanguage(language) {
        if (!store.profile) throw new Error('Sign in first.');
        store.languages.set(store.profile.email.toLowerCase(), language);
        saveLanguages(store.languages);
        store.profile = { ...store.profile, language };
      },
      async changeDefaultPassword() {
        throw new Error('Your password does not need to be changed here');
      },
    },

    companies: {
      async list() { return [...store.companies].sort((a, b) => a.sortOrder - b.sortOrder); },
      async update(id, patch) {
        store.requireAdmin();
        const fields: Partial<Company> = {};
        if (patch.code !== undefined) {
          const code = patch.code.trim().toUpperCase();
          if (!COMPANY_CODE.test(code)) throw new Error('The code must be 2 to 10 letters or digits.');
          if (store.companies.some((c) => c.id !== id && c.code === code)) throw new Error(`The code ${code} is already used by another company.`);
          fields.code = code;
        }
        if (patch.color !== undefined) fields.color = patch.color;
        if (patch.legalName !== undefined) fields.legalName = patch.legalName.trim();
        return updateCompany(id, fields);
      },
      async uploadLogo(id, file) {
        store.requireAdmin();
        const path = `${id}/logo-${Date.now()}-${file.name}`;
        storeFile(path, file);
        return updateCompany(id, { logoPath: path });
      },
      async removeLogo(id) {
        store.requireAdmin();
        return updateCompany(id, { logoPath: null });
      },
      async logoFile(company) {
        if (!company.logoPath) return null;
        if (isBuiltinLogo(company.logoPath)) return fetchBuiltinLogo(company.logoPath);
        return store.files.get(company.logoPath) ?? null;
      },
    },

    employees: {
      async list(companyId) {
        return readableEmployees().filter((e) => e.companyId === companyId).sort((a, b) => a.name.localeCompare(b.name));
      },
      async get(id) { return readableEmployees().find((e) => e.id === id) ?? null; },
      async create(companyId, input) {
        store.requireEdit('employees.list');
        const fields = trimEmployee(input);
        if (!fields.name) throw new Error('Name is required');
        assertEmployeeNumberFree(companyId, fields.employeeNumber);
        const employee: Employee = {
          id: uid(), companyId, name: '', employeeNumber: '', email: '', phone: '', nationalId: '', department: '', position: '', positionAr: '',
          departmentNumber: '', job: '', managerName: '', managerNumber: '',
          status: 'active', joinedOn: null, leftOn: null, hrInactive: false, hrInactiveOn: null, createdAt: nowIso(), updatedAt: nowIso(), ...fields,
        };
        store.employees.push(employee);
        store.log({ action: 'created', entityType: 'employee', entityId: employee.id, entityLabel: employee.name, companyId, employeeId: employee.id });
        return store.seenEmployee(employee);
      },
      async createMany(companyId, inputs) {
        const out: Employee[] = [];
        for (const input of inputs) out.push(await this.create(companyId, input));
        return out;
      },
      async update(id, patch) {
        store.requireEdit('employee.actions', 'employee.basic', 'employee.national_id', 'employee.contact');
        const fields = trimEmployee(patch);
        assertEmployeeColumns(store.employee(id), fields);
        return store.seenEmployee(updateEmployee(id, fields));
      },
      async deactivate(id, on) { store.requireEdit('employee.actions'); return store.seenEmployee(deactivateEmployee(store, id, on)); },
      async reactivate(id) { store.requireEdit('employee.actions'); return store.seenEmployee(updateEmployee(id, { status: 'active', leftOn: null })); },
      async remove(id) { store.requireEdit('employee.actions'); deleteEmployee(store, id); },
      async listInactiveFromHr() {
        const people = readableEmployees().filter((e) => e.hrInactive).sort((a, b) => a.name.localeCompare(b.name));
        const ids = new Set(people.map((e) => e.id));
        const holdings = store.assignments.filter((a) => a.returnedOn === null && a.employeeId && ids.has(a.employeeId) && assignmentVisible(a.itemId)).flatMap((a) => {
          const item = readableItems().find((it) => it.id === a.itemId);
          return item && a.employeeId ? [{ employeeId: a.employeeId, item, since: a.assignedOn }] : [];
        });
        return { employees: people, holdings };
      },
      async approveInactive(id, on) {
        store.requireEdit('employees.inactive');
        if (!store.employee(id).hrInactive) throw new Error('This employee is not marked inactive from HR');
        const left = deactivateEmployee(store, id, on);
        return store.seenEmployee(store.replaceEmployee({ ...left, hrInactive: false, hrInactiveOn: null }));
      },
      async keepActive(id) {
        store.requireEdit('employees.inactive');
        const emp = store.employee(id);
        if (!emp.hrInactive) throw new Error('This employee is not marked inactive from HR');
        store.hrKept.add(id);
        const kept = store.replaceEmployee({ ...emp, hrInactive: false, hrInactiveOn: null, updatedAt: nowIso() });
        store.log({ action: 'hr_kept_active', entityType: 'employee', entityId: id, entityLabel: emp.name, companyId: emp.companyId, employeeId: id });
        return store.seenEmployee(kept);
      },
    },

    dynamics: {
      async sync(company) { return syncFromDynamics(store, store.dynamics, company ?? null); },
    },

    companyDocuments: companyDocumentsApi(store),
    itDocuments: itDocumentsApi(store),
    permissions: permissionsApi(store),
    maintenanceCompanies: maintenanceCompaniesApi(store),

    itNotes: {
      async list() {
        return store.sees('item.it_notes') ? Object.fromEntries(store.itNotes) : {};
      },
      async set(itemId, notes) {
        store.requireEdit('item.it_notes');
        if (!store.items.some((it) => it.id === itemId)) throw new Error('Item not found');
        const text = notes.trim();
        if (text.length > 2000) throw new Error('The IT note is longer than 2000 characters.');
        if (text) store.itNotes.set(itemId, text); else store.itNotes.delete(itemId);
      },
    },

    items: {
      async list(companyId) { return readableItems().filter((it) => it.companyId === companyId); },
      async listWithoutCompany() { return readableItems().filter((it) => it.companyId === null && it.supplierId === null); },
      async listUnpaid() { return readableItems().filter(inUnpaidStock); },
      async listIncoming(companyId) { return readableItems().filter((it) => it.companyId !== companyId && heldByEmployeeOf(companyId, it.id)); },
      async get(id) { return readableItems().find((it) => it.id === id) ?? null; },
      async listByIds(ids) { const wanted = new Set(ids); return readableItems().filter((it) => wanted.has(it.id)); },
      async findBySerialKeys(keys) {
        const wanted = new Set(keys);
        return store.items.filter((it) => { const k = serialKey(it.serial); return k !== null && wanted.has(k); });
      },
      async create(companyId, input, source = 'manual') {
        store.requireEdit(companyId ? 'inventory.stock' : 'inventory.unpaid');
        return store.seenItem(createItem(companyId, input, source));
      },
      async createMany(companyId, inputs, source = 'import') {
        store.requireAdmin();
        return inputs.map((input) => createItem(companyId, input, source));
      },
      async update(id, patch) {
        store.requireEdit('item.details', 'item.notes', 'inventory.unpaid');
        const fields = trimItem(patch);
        assertItemColumns(store.item(id), fields);
        return store.seenItem(updateItem(id, fields));
      },
      async setKind(id, kind) { store.requireEdit('item.details'); return store.seenItem(updateItem(id, { kind })); },
      async setCompany(id, companyId) {
        store.requireEdit('item.actions');
        const it = store.item(id);
        if (it.companyId !== null) throw new Error(`Item ${it.name} already belongs to a company`);
        if (it.supplierId !== null) throw new Error(`Item ${it.name} is in Unpaid stock: it joins a company when an acknowledgement for it is signed`);
        store.company(companyId);
        return store.seenItem(updateItem(id, { companyId }));
      },
      async returnToUnpaidStock(id) { store.requireEdit('item.actions'); return store.seenItem(returnToUnpaidStock(store, id)); },
      async setRetired(id, retired) { store.requireEdit('item.actions'); return store.seenItem(retireItem(store, id, retired)); },
      async remove(id) {
        store.requireEdit('item.actions');
        const it = store.item(id);
        if (it.status !== 'in_stock' && it.status !== 'retired') throw new Error('An item that is with an employee or in maintenance cannot be deleted. Take it back to stock first.');
        store.items = store.items.filter((x) => x.id !== id);
        store.trash.unshift({ kind: 'item', id, label: it.name, detail: it.serial ?? '', companyId: it.companyId, deletedAt: nowIso(), record: it });
        store.log({ action: 'trashed', entityType: 'item', entityId: id, entityLabel: itemLabel(it), companyId: it.companyId });
      },
    },

    assignments: {
      async list(companyId) {
        const ids = new Set(store.items.filter((it) => it.companyId === companyId).map((it) => it.id));
        return store.assignments.filter((a) => (ids.has(a.itemId) || (a.returnedOn === null && heldByEmployeeOf(companyId, a.itemId))) && assignmentVisible(a.itemId));
      },
      async listForItems(itemIds) {
        const ids = new Set(itemIds);
        return store.assignments.filter((a) => ids.has(a.itemId) && assignmentVisible(a.itemId));
      },
      async listForEmployee(employeeId) { return store.assignments.filter((a) => a.employeeId === employeeId && assignmentVisible(a.itemId)); },
    },

    suppliers: {
      async list() {
        return store.sees('settings.suppliers', 'inventory.unpaid') ? [...store.suppliers].sort((a, b) => a.name.localeCompare(b.name)) : [];
      },
      async create(name) {
        store.requireEdit('settings.suppliers', 'inventory.unpaid');
        const supplier: Supplier = { id: uid(), name: supplierName(name) };
        store.suppliers.push(supplier);
        store.log({ action: 'created', entityType: 'supplier', entityId: supplier.id, entityLabel: supplier.name, companyId: null });
        return supplier;
      },
      async rename(id, name) {
        store.requireEdit('settings.suppliers');
        const before = store.supplier(id);
        const renamed: Supplier = { ...before, name: supplierName(name, id) };
        store.suppliers = store.suppliers.map((s) => (s.id === id ? renamed : s));
        if (renamed.name !== before.name) store.log({ action: 'updated', entityType: 'supplier', entityId: id, entityLabel: renamed.name, companyId: null, changes: { name: { from: before.name, to: renamed.name } } });
        return renamed;
      },
      async remove(id) {
        store.requireEdit('settings.suppliers');
        const supplier = store.supplier(id);
        if (store.items.some((it) => it.supplierId === id)) throw new Error('This supplier still has items. Change their supplier or delete them first.');
        store.suppliers = store.suppliers.filter((s) => s.id !== id);
        store.trash.unshift({ kind: 'supplier', id, label: supplier.name, detail: '', companyId: null, deletedAt: nowIso(), record: supplier });
        store.log({ action: 'trashed', entityType: 'supplier', entityId: id, entityLabel: supplier.name, companyId: null });
      },
    },

    custody: {
      async list(companyId) { return readableForms().filter((f) => f.companyId === companyId); },
      async listForEmployee(employeeId) { return readableForms().filter((f) => f.employeeId === employeeId); },
      async get(id) { return readableForms().find((f) => f.id === id) ?? null; },
      async listItems(companyId) {
        const ids = new Set(readableForms().filter((f) => f.companyId === companyId).map((f) => f.id));
        return store.custodyItems.filter((c) => ids.has(c.custodyFormId));
      },
      async itemsOf(formId) { const items = readableItems(); return store.linesOf(formId).flatMap((line) => items.filter((it) => it.id === line.itemId)); },
      async takeBack(items, on) { store.requireEdit('employee.actions', 'item.actions'); takeBackItems(store, items, on); },
      async create(input) { store.requireEdit('employee.actions', 'item.actions', 'inventory.stock', 'inventory.unpaid'); return createAcknowledgement(store, input); },
      async createReturn(input) {
        store.requireEdit('employee.actions', 'item.actions');
        return createReturn(store, input.employeeId, input.itemIds, input.issuedOn, input.notes, 'return', input.conditions);
      },
      async createClearance(input) { store.requireEdit('employee.actions', 'item.actions'); return createReturn(store, input.employeeId, [], input.issuedOn, input.notes, 'clearance'); },
      async createTransfer(input) { store.requireEdit('employee.actions', 'item.actions'); return createTransfer(store, input.itemIds, input.toEmployeeId, input.issuedOn, input.notes); },
      async createCompanyTransfer(input) { store.requireEdit('employee.actions'); return createCompanyTransfer(store, input.employeeId, input.toCompanyId, input.issuedOn, input.notes); },
      async saveGenerated(id, file) {
        store.requireEdit(...FORM_EDIT_KEYS);
        const form = store.form(id);
        const path = `${form.companyId}/${id}/generated-${Date.now()}.pdf`;
        storeFile(path, new Blob([file], { type: PDF_TYPE }));
        return updateForm(id, { generatedPath: path, status: form.status === 'draft' ? 'generated' : form.status });
      },
      async uploadSigned(id, file, signedOn) {
        store.requireEdit(...DOCUMENT_KEYS);
        const form = store.form(id);
        const path = `${form.companyId}/${id}/signed-${Date.now()}-${file.name}`;
        storeFile(path, file);
        return signDocument(store, id, path, signedOn);
      },
      async intake(input) {
        store.requireEdit('acknowledgements', 'employee.documents', 'employee.actions');
        const emp = store.employee(input.employeeId);
        if (emp.status !== 'active') throw new Error('Cannot create an acknowledgement for an employee who has left');
        const path = `${emp.companyId}/uploads/${uid()}-${input.file.name}`;
        storeFile(path, input.file);
        const form: CustodyForm = {
          id: uid(), companyId: emp.companyId, employeeId: emp.id, employeeName: emp.name, number: store.nextDocumentNumber(emp.companyId, 'acknowledgement', input.issuedOn), cancelledNumber: null,
          kind: 'acknowledgement', status: input.signed ? 'signed' : 'generated', origin: 'uploaded', issuedOn: input.issuedOn,
          generatedPath: input.signed ? null : path, signedPath: input.signed ? path : null, signedOn: input.signed ? input.issuedOn : null,
          needsReview: input.needsReview, intake: input.intake, notes: input.notes.trim(), linkedFormId: null, supersededByFormId: null, fromCompanyId: null,
          sourceFile: null, fromImport: false, imported: false,
          createdAt: nowIso(), updatedAt: nowIso(),
        };
        store.custodyForms.unshift(form);
        store.log({ action: 'created', entityType: 'custody_form', entityId: form.id, entityLabel: form.number, companyId: form.companyId, employeeId: emp.id });
        for (const line of input.lines) {
          if (line.action === 'skip') continue;
          if (line.action === 'create') {
            if (!line.newItem) throw new Error('Missing item details');
            linkIntakeItem(store, form, createItem(emp.companyId, line.newItem, 'intake'), 'auto_created');
          } else {
            linkIntakeItem(store, form, store.item(line.itemId ?? ''), line.linkSource ?? 'manual');
          }
        }
        return form;
      },
      async cancel(id, destinations) { store.requireEdit(...DOCUMENT_KEYS); return cancelDocument(store, id, destinations); },
      async replaceSigned(id, file) {
        store.requireEdit(...DOCUMENT_KEYS);
        const form = store.form(id);
        if (form.status !== 'signed') throw new Error('This document has no signed copy');
        const path = `${form.companyId}/${id}/signed-${Date.now()}-${file.name}`;
        storeFile(path, file);
        if (form.signedPath) store.files.delete(form.signedPath);
        store.log({ action: 'signed_copy_replaced', entityType: 'custody_form', entityId: id, entityLabel: form.number, companyId: form.companyId, employeeId: form.employeeId });
        return store.replaceForm({ ...form, signedPath: path, updatedAt: nowIso() });
      },
      async removeSigned(id) { store.requireEdit(...DOCUMENT_KEYS); return unsignDocument(store, id); },
      async remove(id, destinations) { store.requireEdit(...DOCUMENT_KEYS); trashDocument(store, id, destinations); },
      async oldNumbers() { return store.role() === 'admin' && store.profile?.isOwner ? Object.fromEntries(store.oldNumbers) : {}; },
      async resolveReview(id) { store.requireEdit(...FORM_EDIT_KEYS); return updateForm(id, { needsReview: false }); },
      async update(id, patch) {
        store.requireEdit(...FORM_EDIT_KEYS);
        const fields: Partial<CustodyForm> = {};
        if (patch.notes !== undefined) fields.notes = patch.notes;
        if (patch.issuedOn !== undefined) fields.issuedOn = patch.issuedOn;
        return updateForm(id, fields);
      },
      async fileUrl(path) {
        const blob = store.files.get(path);
        if (!blob) throw new Error('This file is not available in the prototype.');
        let url = objectUrls.get(path);
        if (!url) { url = URL.createObjectURL(blob); objectUrls.set(path, url); }
        return url;
      },
      async download(path) {
        const blob = store.files.get(path);
        if (!blob) throw new Error('This file is not available in the prototype.');
        return blob;
      },
    },

    maintenance: {
      async list(companyId) { return readableCases().filter((c) => c.companyId === companyId && c.closedOn === null).sort((a, b) => a.enteredOn.localeCompare(b.enteredOn)); },
      async listInvoiced() { return readableCases().filter((c) => c.invoicePath !== null).sort((a, b) => (b.closedOn ?? '').localeCompare(a.closedOn ?? '')); },
      async listForItem(itemId) { return readableCases().filter((c) => c.itemId === itemId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)); },
      async enter(input) { store.requireEdit('maintenance', 'employee.actions', 'item.actions', 'inventory.stock'); return enterMaintenance(store, input); },
      async saveQuotation(caseId, input) {
        store.requireEdit('maintenance');
        const path = `${caseFile(caseId)}/quotation-${Date.now()}-${input.file.name}`;
        storeFile(path, input.file);
        return saveQuotation(store, caseId, path, input.cost);
      },
      async approveRepair(caseId) { store.requireEdit('maintenance'); return approveRepair(store, caseId); },
      async moveTo(caseId, list) { store.requireEdit('maintenance'); return moveToList(store, caseId, list); },
      async markCameBack(caseId) { store.requireEdit('maintenance'); return markCameBack(store, caseId); },
      async saveInvoice(caseId, input) {
        store.requireEdit('maintenance');
        const path = `${caseFile(caseId)}/invoice-${Date.now()}-${input.file.name}`;
        storeFile(path, input.file);
        return saveInvoice(store, caseId, path, input.cost, input.paidBy);
      },
      async backToStock(caseId) { store.requireEdit('maintenance'); return backToStock(store, caseId); },
      async returnTemporary(itemId) { store.requireEdit('maintenance'); return store.seenItem(returnTemporary(store, itemId)); },
    },

    imports: createImports(store, createItem, updateEmployee, storeFile),

    activity: {
      async list(filter, page) {
        const search = filter.search.trim().toLowerCase();
        if (!store.sees('activity')) return { entries: [], hasMore: false };
        const inList = (e: ActivityEntry) => (filter.batchId ? e.batchId === filter.batchId : filter.entityId || filter.employeeId ? true : e.batchId === null);
        const match = (e: ActivityEntry) => inList(e) && (!filter.companyId || e.companyId === filter.companyId || (ALL_COMPANIES.includes(e.action) && !filter.batchId))
          && (!filter.source || e.source === filter.source)
          && (!filter.action || e.action === filter.action)
          && (!filter.entityType || e.entityType === filter.entityType)
          && (!filter.entityId || e.entityId === filter.entityId)
          && (!filter.employeeId || e.employeeId === filter.employeeId)
          && (!filter.actorId || e.actorId === filter.actorId)
          && (!filter.from || e.occurredAt >= `${filter.from}T00:00:00`)
          && (!filter.to || e.occurredAt <= `${filter.to}T23:59:59.999`)
          && (!page.before || e.occurredAt < page.before)
          && (!search || `${e.entityLabel} ${e.actorLabel} ${e.action} ${Object.values(e.details ?? {}).join(' ')}`.toLowerCase().includes(search));
        const all = store.activity.filter(match);
        return { entries: all.slice(0, page.limit), hasMore: all.length > page.limit };
      },
    },

    users: {
      async list() {
        if (!store.sees('settings.users')) throw new Error('You cannot do this.');
        return [...store.users];
      },
      async create(input) {
        requireUserChange(undefined, input.role);
        if (store.users.some((u) => u.email.toLowerCase() === input.email.trim().toLowerCase())) throw new Error('A user with this email already exists.');
        if (input.password.length < 8) throw new Error('Password must be at least 8 characters');
        if (!input.displayName.trim()) throw new Error('The name is required');
        const user: ManagedUser = { id: uid(), email: input.email.trim(), displayName: input.displayName.trim(), position: input.position.trim(), role: input.role, isOwner: false, createdAt: nowIso(), lastSignInAt: null };
        store.users.push(user);
        store.log({ action: 'created', entityType: 'profile', entityId: user.id, entityLabel: user.email, companyId: null });
      },
      async update(userId, patch) {
        requireUserChange(userId, patch.role);
        const before = store.users.find((u) => u.id === userId);
        if (!before) throw new Error('User not found');
        const self = userId === store.profile?.userId;
        if (patch.role !== undefined && patch.role !== before.role && self) throw new Error('You cannot change your own role');
        if (patch.displayName !== undefined && !patch.displayName.trim()) throw new Error('The name is required');
        const after: ManagedUser = { ...before, displayName: patch.displayName?.trim() ?? before.displayName, position: patch.position?.trim() ?? before.position, role: patch.role ?? before.role };
        store.users = store.users.map((u) => (u.id === userId ? after : u));
        if (self && store.profile) store.profile = { ...store.profile, displayName: after.displayName, position: after.position };
        const changes = diff(before, after);
        if (changes && Object.keys(changes).length) store.log({ action: 'updated', entityType: 'profile', entityId: userId, entityLabel: after.displayName || after.email, companyId: null, changes });
      },
      async resetPassword(userId, password) {
        requireUserChange(userId, undefined);
        const user = store.users.find((u) => u.id === userId);
        if (!user) throw new Error('User not found');
        if (password.length < 8) throw new Error('Password must be at least 8 characters');
        store.log({ action: 'updated', entityType: 'profile', entityId: userId, entityLabel: user.displayName || user.email, companyId: null, changes: { must_change_password: { from: false, to: true } } });
      },
      async remove(userId) {
        requireUserChange(userId, undefined);
        if (userId === store.profile?.userId) throw new Error('You cannot remove your own account');
        const user = store.users.find((u) => u.id === userId);
        if (!user) throw new Error('User not found');
        if (user.isOwner) throw new Error('The owner account cannot be removed');
        store.users = store.users.filter((u) => u.id !== userId);
        store.trash.unshift({ kind: 'user', id: userId, label: user.displayName || user.email, detail: user.email, companyId: null, deletedAt: nowIso(), record: user });
        store.log({ action: 'trashed', entityType: 'profile', entityId: userId, entityLabel: user.displayName || user.email, companyId: null });
      },
    },
    trash: {
      async list() {
        store.requireEdit('settings.recovery');
        return inTrash().map(({ record: _record, ...entry }) => entry);
      },
      async restore(kind, id) {
        store.requireEdit('settings.recovery');
        const found = inTrash().find((t) => t.kind === kind && t.id === id);
        if (!found) throw new Error('This is no longer in the Trash');
        if (found.kind === 'company_document') {
          const document = found.record as CompanyDocument;
          if (store.companyDocuments.some((d) => d.companyId === document.companyId && d.kind === document.kind)) {
            throw new Error('This company has a newer document of this kind. Delete that one first, then restore this one.');
          }
          store.trash = store.trash.filter((t) => t !== found);
          store.companyDocuments = [...store.companyDocuments, document];
          store.log({ action: 'restored', entityType: 'company_document', entityId: document.companyId, entityLabel: document.kind, companyId: document.companyId, details: { file: document.fileName } });
          return;
        }
        store.trash = store.trash.filter((t) => t !== found);
        if (found.kind === 'employee') store.employees.push(found.record as Employee);
        else if (found.kind === 'item') store.items.unshift(found.record as Item);
        else if (found.kind === 'supplier') store.suppliers.push(found.record as Supplier);
        else if (found.kind === 'document') store.custodyForms.unshift(found.record as CustodyForm);
        else store.users.push(found.record as ManagedUser);
        const entityType = found.kind === 'user' ? 'profile' : found.kind === 'document' ? 'custody_form' : found.kind;
        const employeeId = found.kind === 'employee' ? id : found.kind === 'document' ? (found.record as CustodyForm).employeeId : null;
        store.log({ action: 'restored', entityType, entityId: id, entityLabel: found.label, companyId: found.companyId, employeeId });
      },
      async purge() {
        store.requireEdit('settings.recovery');
        const expired = store.trash.filter((t) => !inTrash().includes(t));
        store.trash = inTrash();
        for (const t of expired) {
          if (t.kind === 'employee') forgetEmployee(store, t.id);
          else if (t.kind === 'item') {
            store.assignments = store.assignments.filter((a) => a.itemId !== t.id);
            store.custodyItems = store.custodyItems.filter((c) => c.itemId !== t.id);
          } else if (t.kind === 'document') {
            const form = t.record as CustodyForm;
            store.custodyItems = store.custodyItems.filter((c) => c.custodyFormId !== form.id);
            store.assignments = store.assignments.map((a) => (a.custodyFormId === form.id ? { ...a, custodyFormId: null } : a));
            for (const path of [form.generatedPath, form.signedPath]) if (path) store.files.delete(path);
            store.oldNumbers.delete(form.id);
          } else if (t.kind === 'company_document') store.files.delete((t.record as CompanyDocument).filePath);
        }
      },
    },
  };
}
