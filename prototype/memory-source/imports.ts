import type { ImportApi } from '@/data/source';
import type { CustodyForm, Employee, ImportItem, Item, ItemInput } from '@/data/types';
import { CURRENT_FORM_FROM } from '@/lib/derive';
import { itemLabel } from '@/lib/format';
import { serialKey } from '@/lib/serials';
import { addLine, newForm } from './lifecycle';
import { MemoryStore, nowIso, uid } from './store';
import { sampleImportFiles } from '../import-sample';

type CreateItem = (companyId: string | null, input: ItemInput, source: Item['source']) => Item;
type UpdateEmployee = (id: string, patch: Partial<Employee>) => Employee;

const EMPLOYEE_FIELDS = ['name', 'email', 'phone', 'nationalId', 'position', 'positionAr', 'departmentNumber', 'department', 'job', 'joinedOn', 'managerName'] as const;

export function createImports(store: MemoryStore, createItem: CreateItem, updateEmployee: UpdateEmployee, storeFile: (path: string, blob: Blob) => void): ImportApi {
  const importItem = (companyId: string | null, line: { input: ItemInput; ordinal: number }, holder: { employeeId: string; on: string } | null): { item: Item; created: boolean } | null => {
    const key = serialKey(line.input.serial);
    if (key) {
      const found = store.items.filter((it) => serialKey(it.serial) === key).sort((a, b) => Number(b.companyId === companyId) - Number(a.companyId === companyId))[0];
      if (found) return { item: found, created: false };
    } else {
      const same = store.items.filter((it) => !it.serial && it.companyId === companyId && it.supplierId === (line.input.supplierId ?? null) && it.name === line.input.name.trim() && it.model === line.input.model.trim()
        && (holder ? store.assignments.some((a) => a.itemId === it.id && a.employeeId === holder.employeeId && a.assignedOn === holder.on) : it.status === 'in_stock'));
      if (same.length >= Math.max(line.ordinal, 1)) return null;
    }
    const condition = line.input.supplierId ? 'new' : 'used';
    return { item: createItem(companyId, { ...line.input, condition }, 'import'), created: true };
  };

  return {
    async begin() {
      store.requireAdmin();
      store.batch = null;
      const id = store.log({ action: 'imported', entityType: 'import', entityId: null, entityLabel: '', companyId: null, details: {} });
      store.batch = id;
      return id;
    },
    async finish(batch) {
      store.requireAdmin();
      store.batch = null;
      const lines = store.activity.filter((e) => e.batchId === batch);
      const created = (type: string) => lines.filter((e) => e.entityType === type && (e.action === 'created' || e.action === 'auto_created')).length;
      if (!lines.length) { store.activity = store.activity.filter((e) => e.id !== batch); return; }
      store.activity = store.activity.map((e) => (e.id === batch ? {
        ...e, occurredAt: nowIso(),
        details: { employees: created('employee'), employees_updated: lines.filter((x) => x.entityType === 'employee' && x.action === 'updated').length, items: created('item'), documents: created('custody_form') },
      } : e));
      store.activity.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt) || b.id - a.id);
    },
    async employees(rows) {
      store.requireAdmin();
      const result = { created: 0, updated: 0, unchanged: 0 };
      for (const { companyId, input } of rows) {
        store.company(companyId);
        const fields: Partial<Employee> = {
          name: input.name.trim(), email: input.email.trim(), phone: input.phone, nationalId: input.nationalId.trim(), position: input.position.trim(),
          positionAr: (input.positionAr ?? '').trim(), departmentNumber: (input.departmentNumber ?? '').trim(), department: input.department.trim(),
          job: (input.job ?? '').trim(), joinedOn: input.joinedOn || null, managerName: input.managerName.trim(),
        };
        const existing = store.employees.find((e) => e.companyId === companyId && e.employeeNumber === input.employeeNumber);
        if (!existing) {
          const employee: Employee = {
            id: uid(), companyId, employeeNumber: input.employeeNumber, name: '', email: '', phone: '', nationalId: '', department: '', position: '', positionAr: '',
            departmentNumber: '', job: '', managerName: '', managerNumber: '', status: 'active', joinedOn: null, leftOn: null, hrInactive: false, hrInactiveOn: null, createdAt: nowIso(), updatedAt: nowIso(), ...fields,
          };
          store.employees.push(employee);
          store.log({ action: 'created', entityType: 'employee', entityId: employee.id, entityLabel: employee.name, companyId, employeeId: employee.id });
          result.created++;
        } else if (EMPLOYEE_FIELDS.some((k) => existing[k] !== fields[k])) {
          updateEmployee(existing.id, fields);
          result.updated++;
        } else {
          result.unchanged++;
        }
      }
      return result;
    },

    async legacyDocument(document) {
      store.requireAdmin();
      const emp = store.employees.find((e) => e.companyId === document.companyId && e.employeeNumber === document.employeeNumber);
      if (!emp) throw new Error(`Employee ${document.employeeNumber} was not found in this company`);
      if (document.signed && (!document.sourceFile || !document.file)) throw new Error('A signed document needs its PDF');

      let form: CustodyForm | undefined = document.signed
        ? store.custodyForms.find((f) => f.sourceFile === document.sourceFile)
        : store.custodyForms.find((f) => f.employeeId === emp.id && f.kind === 'legacy' && f.issuedOn === document.issuedOn && f.origin === 'generated' && (f.status === 'draft' || f.status === 'generated'));
      const formCreated = !form;
      if (!form) {
        const fields = { companyId: document.companyId, employeeId: emp.id, kind: 'legacy' as const, issuedOn: document.issuedOn, notes: '' };
        if (document.signed && document.file && document.sourceFile) {
          const path = `${document.companyId}/import/${document.sourceFile}`;
          storeFile(path, document.file);
          form = newForm(store, { ...fields, status: 'signed', origin: 'uploaded', signedPath: path, signedOn: document.issuedOn, sourceFile: document.sourceFile, imported: true });
        } else {
          form = newForm(store, { ...fields, fromImport: document.issuedOn < CURRENT_FORM_FROM, imported: true });
        }
      }

      const result = { formId: form.id, number: form.number, formCreated, itemsCreated: 0, itemsLinked: 0, itemsExisting: 0, skipped: [] as Array<{ item: string; reason: string }> };
      const link = (line: ImportItem, target: CustodyForm) => {
        const found = importItem(document.companyId, line, { employeeId: emp.id, on: document.issuedOn });
        if (!found) { result.itemsExisting++; return; }
        if (found.created) result.itemsCreated++;
        const item = found.item;
        if (store.linesOf(target.id).some((l) => l.itemId === item.id)) { result.itemsExisting++; return; }
        if (item.status !== 'in_stock' || item.companyId !== document.companyId) {
          result.skipped.push({ item: itemLabel(item), reason: item.companyId !== document.companyId ? 'the serial already exists in another company' : `the item is already ${item.status.replace('_', ' ')}` });
          return;
        }
        addLine(store, target, item, 'manual', 'live', line.ackCondition);
        store.openAssignmentFor(item.id, emp, document.issuedOn, target.id);
        store.setItemState(item.id, document.signed || target.fromImport ? 'assigned' : 'on_hold', emp, target.number);
        result.itemsLinked++;
      };
      for (const line of document.items) link(line, form);
      if (!document.signed && store.linesOf(form.id).filter((l) => l.lineStatus === 'live').length > 5) {
        throw new Error(`A legacy acknowledgement holds at most five items (${document.employeeNumber} on ${document.issuedOn})`);
      }
      return result;
    },

    async assignedItem(row) {
      store.requireAdmin();
      const emp = store.employees.find((e) => e.companyId === row.companyId && e.employeeNumber === row.employeeNumber);
      if (!emp) throw new Error(`Employee ${row.employeeNumber} was not found in this company`);
      const found = importItem(row.companyId, row, { employeeId: emp.id, on: row.assignedOn });
      if (!found) return { created: false, reason: null };
      const item = found.item;
      if (!found.created) {
        const mine = store.assignments.some((a) => a.itemId === item.id && a.employeeId === emp.id && a.assignedOn === row.assignedOn);
        return { created: false, reason: mine ? null : item.companyId !== row.companyId ? 'the serial already exists in another company' : `the item already exists and is ${item.status.replace('_', ' ')}` };
      }
      store.openAssignmentFor(item.id, emp, row.assignedOn, null);
      store.setItemState(item.id, 'assigned', emp, 'the import, with no acknowledgement');
      return { created: true, reason: null };
    },

    async stockItem(item) {
      store.requireAdmin();
      if (item.companyId) store.company(item.companyId);
      let supplierId: string | null = null;
      const supplier = item.supplier?.trim();
      if (supplier) {
        if (item.companyId) throw new Error('An item with a supplier goes to Unpaid stock and has no company');
        let known = store.suppliers.find((s) => s.name.toLowerCase() === supplier.toLowerCase());
        if (!known) {
          known = { id: uid(), name: supplier };
          store.suppliers.push(known);
          store.log({ action: 'created', entityType: 'supplier', entityId: known.id, entityLabel: known.name, companyId: null });
        }
        supplierId = known.id;
      }
      const found = importItem(item.companyId, { input: { ...item.input, supplierId }, ordinal: item.ordinal }, null);
      return { created: Boolean(found?.created) };
    },

    sampleFiles: sampleImportFiles,
  };
}
