import { describe, expect, it } from 'vitest';
import type { ActivityEntry, CustodyForm } from '@/data/types';
import { describeEntry, entryAsSeen, shownNumber } from '@/features/activity/describe';
import { isImportedDocument } from './derive';
import { documentRef, originLabel } from './format';
import { generatePassword } from './password';
import { newestBestFirst } from './rating';

describe('devices are listed newest and best first', () => {
  it('puts the best rating first, then the newest, and the unrated last', () => {
    const items = [
      { id: 'old', rating: 'Old', createdAt: '2026-11-01T00:00:00Z' },
      { id: 'none', rating: '', createdAt: '2026-11-30T00:00:00Z' },
      { id: 'good-older', rating: 'Good', createdAt: '2026-01-01T00:00:00Z' },
      { id: 'excellent', rating: 'Excellent', createdAt: '2025-06-01T00:00:00Z' },
      { id: 'good-newer', rating: 'Good', createdAt: '2026-10-01T00:00:00Z' },
      { id: 'fair', rating: 'Fair', createdAt: '2026-11-15T00:00:00Z' },
      { id: 'basic', rating: 'Basic', createdAt: '2026-11-20T00:00:00Z' },
    ];
    expect([...items].sort(newestBestFirst).map((it) => it.id)).toEqual(['excellent', 'good-newer', 'good-older', 'fair', 'basic', 'old', 'none']);
  });
});

describe('documents in the lists', () => {
  const form = (extra: Partial<CustodyForm>): CustodyForm => ({
    id: 'f-1', companyId: 'co-1', employeeId: 'e-1', employeeName: 'Sara', number: 'N/A', kind: 'legacy', status: 'signed', origin: 'generated', issuedOn: '2025-03-01',
    generatedPath: null, signedPath: null, signedOn: null, needsReview: false, intake: null, notes: '', linkedFormId: null, supersededByFormId: null, fromCompanyId: null,
    sourceFile: null, fromImport: false, imported: false, createdAt: '2025-03-01T00:00:00Z', updatedAt: '2025-03-01T00:00:00Z', ...extra,
  } as CustodyForm);

  it('reads a document with no number as a document whose number is N/A', () => {
    expect(documentRef('N/A')).toBe('Document, no. N/A');
    expect(documentRef('LM-2027-0004')).toBe('LM-2027-0004');
  });

  it('says "From import" only for what came from the import, never for a document made in the site', () => {
    expect(originLabel(form({ imported: true, fromImport: true }))).toBe('From import');
    expect(originLabel(form({ imported: true, origin: 'uploaded', sourceFile: 'Lamsa - Sara - 2025-03-01.pdf' }))).toBe('From import');
    expect(isImportedDocument(form({ fromImport: true }))).toBe(false);
    expect(originLabel(form({ fromImport: true }))).toBe('Made in the site');
    expect(originLabel(form({}))).toBe('Made in the site');
    expect(originLabel(form({ origin: 'uploaded' }))).toBe('Uploaded file');
  });
});

describe('Activity as each user reads it', () => {
  const entry = (extra: Partial<ActivityEntry>): ActivityEntry => ({
    id: 1, occurredAt: '2026-11-20T10:00:00Z', actorId: null, actorLabel: 'Admin', source: 'user', action: 'state_changed', entityType: 'item', entityId: 'i-1',
    entityLabel: 'MacBook Pro 14', companyId: 'co-1', employeeId: null, changes: null, details: null, batchId: null, ...extra,
  });

  it('shows a document number from before 2027 as N/A, as everywhere else', () => {
    expect([shownNumber('LM-2026-0012'), shownNumber('LS-LG-2025-0003'), shownNumber('LS-RT-2026-0001'), shownNumber('LM-2027-0001'), shownNumber('MacBook Pro')])
      .toEqual(['N/A', 'N/A', 'N/A', 'LM-2027-0001', 'MacBook Pro']);
    const signed = entryAsSeen(entry({ action: 'custody_signed', entityType: 'custody_form', entityLabel: 'LS-LG-2026-0007' }));
    expect(describeEntry(signed)).toBe('uploaded the signed copy of a document dated before 2027');
    const assigned = entryAsSeen(entry({ action: 'assigned', details: { employee: 'Sara', custody_number: 'LM-2026-0003' } }));
    expect(describeEntry(assigned)).toBe('assigned MacBook Pro 14 to Sara, acknowledgement N/A');
    const renamed = entryAsSeen(entry({ action: 'updated', entityType: 'custody_form', entityLabel: 'N/A', changes: { number: { from: 'LM-2026-0003', to: 'N/A' } } }));
    expect(renamed.changes?.number).toEqual({ from: 'N/A', to: 'N/A' });
  });
});

describe('Generate password', () => {
  it('makes 14 characters with a capital, a small letter, a digit and a symbol, different every time', () => {
    const made = Array.from({ length: 200 }, () => generatePassword());
    for (const p of made) {
      expect(p).toHaveLength(14);
      expect(p).toMatch(/[A-Z]/);
      expect(p).toMatch(/[a-z]/);
      expect(p).toMatch(/[2-9]/);
      expect(p).toMatch(/[!@#$%*?]/);
      expect(p).not.toMatch(/[0O1lI]/);
    }
    expect(new Set(made).size).toBe(made.length);
  });
});
