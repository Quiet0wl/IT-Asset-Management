import type { EnterMaintenanceInput, MaintenanceCompaniesApi } from '@/data/source';
import type { Item, ItemStatus, MaintenanceCase, MaintenanceCompany, MaintenanceCompanyInput, MaintenanceList, MaintenancePayer } from '@/data/types';
import { itemLabel } from '@/lib/format';
import { today } from '@/lib/dates';
import { voidEmptyAcknowledgements } from './lifecycle';
import { MemoryStore, nowIso, uid } from './store';

function logStep(store: MemoryStore, item: Item, step: string, employeeId: string | null, details: Record<string, unknown> = {}): void {
  store.log({ action: 'maintenance', entityType: 'item', entityId: item.id, entityLabel: itemLabel(item), companyId: item.companyId, employeeId, details: { step, ...details } });
}

const setStatus = (store: MemoryStore, itemId: string, status: ItemStatus): void => {
  store.replaceItem({ ...store.item(itemId), status, updatedAt: nowIso() });
};

function openCase(store: MemoryStore, caseId: string): MaintenanceCase {
  const found = store.maintenance.find((c) => c.id === caseId);
  if (!found) throw new Error('Maintenance record not found');
  if (found.closedOn !== null) throw new Error('This device already left maintenance');
  return found;
}

function save(store: MemoryStore, updated: MaintenanceCase): MaintenanceCase {
  store.maintenance = store.maintenance.map((c) => (c.id === updated.id ? updated : c));
  return updated;
}

function releaseTemporary(store: MemoryStore, itemId: string): void {
  const open = store.openAssignment(itemId);
  store.closeAssignment(itemId, today(), 'temporary_returned');
  setStatus(store, itemId, 'in_stock');
  logStep(store, store.item(itemId), 'temporary_returned', open?.employeeId ?? null, { employee: open?.employeeName ?? '' });
}

export function enterMaintenance(store: MemoryStore, input: EnterMaintenanceInput): MaintenanceCase {
  const problem = input.problem.trim();
  if (!problem) throw new Error('Describe the problem');
  const company = store.maintenanceCompanies.find((m) => m.id === input.maintenanceCompanyId);
  if (!company) throw new Error('Choose the maintenance company');
  const it = store.item(input.itemId);
  if (it.companyId === null) throw new Error('Only an item of a company goes to maintenance');
  if (it.status !== 'in_stock' && it.status !== 'assigned') throw new Error(`Only an item in stock or assigned to an employee can go to maintenance: ${it.name} is ${it.status.replace('_', ' ')}`);
  const holder = store.openAssignment(it.id);

  let temporary: Item | null = null;
  if (input.temporaryItemId) {
    if (!holder?.employeeId) throw new Error('Only a device held by an employee is replaced by a temporary one');
    temporary = store.item(input.temporaryItemId);
    if (temporary.status !== 'in_stock' || temporary.companyId !== it.companyId) throw new Error('The temporary device must be in the stock of the same company');
    store.openAssignmentFor(temporary.id, store.employee(holder.employeeId), today(), null);
    setStatus(store, temporary.id, 'temporary');
  }

  setStatus(store, it.id, 'maintenance');
  const created: MaintenanceCase = {
    id: uid(), itemId: it.id, companyId: it.companyId, list: 'repairable', problem, enteredOn: today(), employeeId: holder?.employeeId ?? null,
    employeeName: holder?.employeeName ?? '', temporaryItemId: temporary?.id ?? null, quotationPath: null, repairPlace: '', cost: null, repairApproved: false,
    maintenanceCompanyId: company.id, returnedOn: null, invoicePath: null, invoiceCost: null, paidBy: null, closedOn: null, createdAt: nowIso(),
  };
  store.maintenance.push(created);
  logStep(store, it, 'entered', created.employeeId, { problem, maintenance_company: company.nameEn, employee: created.employeeName, temporary: temporary ? itemLabel(temporary) : null });
  if (temporary) logStep(store, temporary, 'temporary_given', created.employeeId, { employee: created.employeeName, instead_of: itemLabel(it) });
  return created;
}

const companyOf = (store: MemoryStore, current: MaintenanceCase): string | null => store.maintenanceCompanies.find((m) => m.id === current.maintenanceCompanyId)?.nameEn ?? null;

export function saveQuotation(store: MemoryStore, caseId: string, path: string, cost: number): MaintenanceCase {
  const current = openCase(store, caseId);
  if (!Number.isFinite(cost) || cost < 0) throw new Error('Enter the cost');
  const updated = save(store, { ...current, quotationPath: path, cost });
  logStep(store, store.item(updated.itemId), 'quotation', updated.employeeId, { cost: updated.cost });
  return updated;
}

export function approveRepair(store: MemoryStore, caseId: string): MaintenanceCase {
  const current = openCase(store, caseId);
  if (current.list !== 'repairable') throw new Error('Move the device to the Repairable list first');
  if (!current.quotationPath) throw new Error('Upload the quotation first');
  const updated = save(store, { ...current, repairApproved: true });
  logStep(store, store.item(updated.itemId), 'repair_approved', updated.employeeId, { maintenance_company: companyOf(store, updated), cost: updated.cost });
  return updated;
}

export function moveToList(store: MemoryStore, caseId: string, list: MaintenanceList): MaintenanceCase {
  const current = openCase(store, caseId);
  if (current.list === list) throw new Error('The device is already on that list');
  if (list === 'damaged') {
    const holder = store.openAssignment(current.itemId);
    if (holder) {
      store.releaseAckLine(current.itemId, today(), null);
      store.closeAssignment(current.itemId, today(), 'damaged');
    }
    setStatus(store, current.itemId, 'damaged');
    logStep(store, store.item(current.itemId), 'moved_to_damaged', holder?.employeeId ?? null, { employee: holder?.employeeName ?? '' });
    return save(store, { ...current, list, repairApproved: false });
  }
  setStatus(store, current.itemId, 'maintenance');
  logStep(store, store.item(current.itemId), 'moved_to_repairable', null);
  return save(store, { ...current, list });
}

export function markCameBack(store: MemoryStore, caseId: string): MaintenanceCase {
  const current = openCase(store, caseId);
  if (current.list !== 'repairable') throw new Error('Only a device on the Repairable list comes back repaired');
  if (current.returnedOn) throw new Error('This device already came back');
  logStep(store, store.item(current.itemId), 'came_back', current.employeeId, { employee: current.employeeName });
  return save(store, { ...current, returnedOn: today() });
}

export function saveInvoice(store: MemoryStore, caseId: string, path: string, cost: number, paidBy: MaintenancePayer): MaintenanceCase {
  const current = openCase(store, caseId);
  if (!current.returnedOn) throw new Error('Mark the device as came back first');
  if (!Number.isFinite(cost) || cost < 0) throw new Error('Enter the amount of the invoice');
  if (paidBy === 'employee' && !current.employeeId) throw new Error('This device was in stock: only the company can have paid');
  const holder = store.openAssignment(current.itemId);
  setStatus(store, current.itemId, holder ? 'assigned' : 'in_stock');
  if (current.temporaryItemId && store.items.some((it) => it.id === current.temporaryItemId && it.status === 'temporary')) releaseTemporary(store, current.temporaryItemId);
  logStep(store, store.item(current.itemId), 'invoice', holder?.employeeId ?? null, { employee: holder?.employeeName ?? '', cost, paid_by: paidBy });
  return save(store, { ...current, invoicePath: path, invoiceCost: cost, paidBy, closedOn: today() });
}

export function backToStock(store: MemoryStore, caseId: string): MaintenanceCase {
  const current = openCase(store, caseId);
  const holder = current.list === 'repairable' ? store.openAssignment(current.itemId) : undefined;
  if (holder) {
    store.releaseAckLine(current.itemId, today(), null);
    store.closeAssignment(current.itemId, today(), 'manual');
    if (holder.employeeId) voidEmptyAcknowledgements(store, holder.employeeId);
  }
  setStatus(store, current.itemId, 'in_stock');
  logStep(store, store.item(current.itemId), 'back_to_stock', holder?.employeeId ?? null, { employee: holder?.employeeName ?? '' });
  return save(store, { ...current, closedOn: today() });
}

export function returnTemporary(store: MemoryStore, itemId: string): Item {
  const it = store.item(itemId);
  if (it.status !== 'temporary') throw new Error(`Item ${it.name} is not a temporary device`);
  releaseTemporary(store, itemId);
  return store.item(itemId);
}

export function maintenanceCompaniesApi(store: MemoryStore): MaintenanceCompaniesApi {
  const clean = (input: MaintenanceCompanyInput): MaintenanceCompanyInput => {
    const out = { nameEn: input.nameEn.trim(), nameAr: input.nameAr.trim(), mobile: input.mobile.trim(), email: input.email.trim() };
    if (!out.nameEn) throw new Error('Enter the name in English.');
    return out;
  };
  return {
    async list() {
      return store.sees('maintenance', 'maintenance.companies', 'maintenance.spending', 'item.maintenance')
        ? [...store.maintenanceCompanies].sort((a, b) => a.nameEn.localeCompare(b.nameEn)) : [];
    },
    async create(input) {
      store.requireEdit('maintenance.companies');
      const created: MaintenanceCompany = { id: uid(), ...clean(input) };
      store.maintenanceCompanies.push(created);
      return created;
    },
    async update(id, input) {
      store.requireEdit('maintenance.companies');
      if (!store.maintenanceCompanies.some((m) => m.id === id)) throw new Error('The maintenance company was not found. Reload the page.');
      const updated: MaintenanceCompany = { id, ...clean(input) };
      store.maintenanceCompanies = store.maintenanceCompanies.map((m) => (m.id === id ? updated : m));
      return updated;
    },
  };
}
