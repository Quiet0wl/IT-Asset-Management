import { describe, expect, it } from 'vitest';
import type { ActivityEntry } from '@/data/types';
import { describeEntry, fieldLabel, importSummary, valueLabel } from './describe';

const entry = (patch: Partial<ActivityEntry>): ActivityEntry => ({
  id: 1, occurredAt: '2026-12-01T00:00:00.000Z', actorId: null, actorLabel: 'Sample', source: 'user', action: 'updated', entityType: 'item', entityId: 'i-1',
  entityLabel: 'iPhone 14 (SAMPLE1)', companyId: 'co-1', employeeId: null, changes: null, details: null, batchId: null, ...patch,
});

describe('readable labels in the activity log', () => {
  it('shows the words for stored values, not the values themselves', () => {
    expect([valueLabel('status', 'in_stock'), valueLabel('status', 'assigned'), valueLabel('status', 'left'), valueLabel('status', 'generated')]).toEqual(['In stock', 'Assigned', 'Inactive', 'Awaiting signature']);
    expect([valueLabel('condition_out', 'used'), valueLabel('kind', 'accessory'), valueLabel('role', 'admin'), valueLabel('role', 'procurement_manager')]).toEqual(['Used', 'Accessory', 'IT', 'Procurement manager']);
    expect([valueLabel('must_change_password', true), valueLabel('leftOn', '2026-12-20'), valueLabel('notes', ''), valueLabel('name', 'Sample')]).toEqual(['Yes', '20 Dec 2026', 'empty', 'Sample']);
  });

  it('names the fields the same whichever data source wrote them', () => {
    expect([fieldLabel('employee_number'), fieldLabel('employeeNumber'), fieldLabel('left_on'), fieldLabel('company_id')]).toEqual(['Personnel number', 'Personnel number', 'Inactive from', 'Company']);
  });

  it('describes an import as one sentence', () => {
    expect(importSummary({ employees: 852, items: 942, documents: 525 })).toBe('852 employees, 942 items and 525 documents');
    expect(describeEntry(entry({ action: 'imported', entityType: 'import', entityLabel: '', details: { items: 942 } }))).toBe('imported 942 items');
  });

  it('describes a sync from Dynamics, a failed one and the Inactive from HR mark', () => {
    expect(describeEntry(entry({ action: 'synced', entityType: 'sync', entityLabel: '', details: { added: 5, updated: 12, marked: 2, cleared: 0, in_trash: 0 } })))
      .toBe('synced from Dynamics: 5 added, 12 updated, 2 marked inactive from HR');
    expect(describeEntry(entry({ action: 'sync_failed', entityType: 'sync', entityLabel: '', details: { reason: 'Dynamics did not return Employees: 401 Unauthorized' } })))
      .toBe('tried to sync from Dynamics, but it failed: Dynamics did not return Employees: 401 Unauthorized Nothing was changed.');
    expect(describeEntry(entry({ action: 'hr_marked_inactive', entityType: 'employee', entityLabel: 'Sample', details: { ended_on: '2026-11-25' } })))
      .toBe('marked Sample inactive from HR: the employment ended on 25 Nov 2026');
    expect(describeEntry(entry({ action: 'hr_kept_active', entityType: 'employee', entityLabel: 'Sample' }))).toBe('kept Sample active; the Inactive from HR mark was removed');
  });

  it('describes a take-back, a handover before 2027, a transfer and Recovery', () => {
    expect(describeEntry(entry({ action: 'state_changed', changes: { status: { from: 'assigned', to: 'in_stock' } }, details: { employee: 'Sample', document: null, admin_delete: false } })))
      .toBe('took iPhone 14 (SAMPLE1) back from Sample to stock');
    expect(describeEntry(entry({ action: 'state_changed', changes: { status: { from: 'in_stock', to: 'assigned' } }, details: { employee: 'Sample', document: 'N/A', admin_delete: false } })))
      .toBe('moved iPhone 14 (SAMPLE1) from in stock to assigned (Sample)');
    expect(describeEntry(entry({ action: 'transferred', details: { from_employee: 'One', employee: 'Two', document: 'N/A' } }))).toBe('transferred iPhone 14 (SAMPLE1) from One to Two');
    expect(describeEntry(entry({ action: 'trashed' }))).toBe('deleted item iPhone 14 (SAMPLE1): it is in Recovery for 30 days');
    expect(describeEntry(entry({ action: 'restored' }))).toBe('restored item iPhone 14 (SAMPLE1) from Recovery');
    expect(describeEntry(entry({ action: 'trashed', entityType: 'custody_form', entityLabel: 'N/A' }))).toBe('deleted document a document dated before 2027: it is in Recovery for 30 days');
    expect(describeEntry(entry({ action: 'restored', entityType: 'company_document', entityLabel: 'vat_certificate', details: { file: 'vat.pdf' } }))).toBe('restored company document VAT Certificate (vat.pdf) from Recovery');
    expect(describeEntry(entry({ action: 'signed_copy_removed', entityType: 'custody_form', entityLabel: 'LAMSA-2027-0001' }))).toBe('removed the signed copy of LAMSA-2027-0001');
    expect(describeEntry(entry({ action: 'returned_to_holder', details: { employee: 'One', from_employee: 'Two', document: 'LAMSA-2027-0002' } }))).toBe('gave iPhone 14 (SAMPLE1) back to One: the transfer to Two was cancelled');
    expect(describeEntry(entry({ action: 'maintenance', details: { step: 'back_to_stock', employee: 'One' } }))).toBe('put iPhone 14 (SAMPLE1) back in stock; it left One');
  });
});
