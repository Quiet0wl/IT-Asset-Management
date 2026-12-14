import { describe, expect, it } from 'vitest';
import type { Item } from '@/data/types';
import { findSerials } from './find-serials';
import { matchSerials } from './match-serials';
import { buildReviewLines, linesToCommit, suggestEmployee } from './plan';

const item = (id: string, serial: string | null, companyId = 'co-1'): Item => ({
  id, companyId, supplierId: null, kind: 'device', category: '', name: `Item ${id}`, brand: '', model: '', serial, specs: '', condition: 'used', rating: '', color: '',
  status: 'in_stock', source: 'manual', notes: '', createdAt: '', updatedAt: '',
});

const FORM_TEXT = `Asset Acknowledgement Form
Contact Information: -
Date\t12/03/2026
Name\tAreej Al-Mutlaq
Designation\tIT Manager
Company\tLamsa
Contact Number\t0501234567
Department\tInformation Technology
ID\t1098765432
Item Type\tLaptop
Serial Number\tC02XK1R2JGH5
Brand\tApple
Model Number\tMacBook Pro 14
Specification: - M3 Pro, 18 GB, 512 GB
Employee Signature\tShared Services Director Signature`;

describe('findSerials', () => {
  it('reads the labelled serial and the form fields from a custody document', () => {
    const { serials, fields } = findSerials(FORM_TEXT);
    expect(serials[0]).toMatchObject({ key: 'C02XK1R2JGH5', score: 100, labelled: true });
    expect(fields).toMatchObject({ name: 'Areej Al-Mutlaq', id: '1098765432', designation: 'IT Manager', brand: 'Apple', model: 'MacBook Pro 14', contact: '0501234567', date: '12/03/2026' });
    expect(serials.some((s) => s.key === '0501234567')).toBe(false);
    expect(serials.some((s) => s.key === '1098765432')).toBe(false);
  });

  it('finds unlabelled serials by shape and ranks labelled ones first', () => {
    const { serials } = findSerials('Devices issued: 7XQ4R23 and PF4K8M2X. S/N: H4N2P7LQ9XV1. Form No. LAMSA-2026-0031 dated 2026-03-12.');
    expect(serials.map((s) => s.key)).toEqual(['H4N2P7LQ9XV1', '7XQ4R23', 'PF4K8M2X']);
    expect(serials.some((s) => s.raw.startsWith('LAMSA-'))).toBe(false);
    const table = findSerials('# \tITEM TYPE\tBRAND\tMODEL / SPECIFICATION\tSERIAL NUMBER\tCONDITION\tQTY\n1\tMacBook Pro 16\tApple\tA2991, M3 Max\tNUKHBAWI1X9K2L3M\tNew\t1');
    expect(table.serials.map((s) => s.raw)).not.toContain('CONDITION');
    expect(table.serials[0]?.raw).toBe('NUKHBAWI1X9K2L3M');
  });

  it('returns nothing useful for text without serials', () => {
    const { serials } = findSerials('Signed by the employee on the date above. Thank you.');
    expect(serials).toHaveLength(0);
  });
});

describe('matchSerials', () => {
  const company = [item('a', 'C02XK1R2JGH5'), item('b', '7XQ4R23'), item('c', null)];
  const { serials } = findSerials('Serial Number: C02-XK1R2JGH5. Serial Number: 7XQ4RZ3. Serial Number: ZZZ99999. Serial Number: ABCD1234EF');

  it('links exact matches, flags confusable near matches, and finds items in other companies', () => {
    const matches = matchSerials(serials, company, [item('x', 'ABCD1234EF', 'co-2')]);
    const byRaw = Object.fromEntries(matches.map((m) => [m.candidate.key, m]));
    expect(byRaw['C02XK1R2JGH5']).toMatchObject({ kind: 'exact', item: { id: 'a' } });
    expect(byRaw['7XQ4RZ3']).toMatchObject({ kind: 'possible', item: { id: 'b' } });
    expect(byRaw['ZZZ99999']).toMatchObject({ kind: 'none' });
    expect(byRaw['ABCD1234EF']).toMatchObject({ kind: 'cross_company', item: { id: 'x' } });
  });

  it('builds review lines that link exact matches and create the rest, then maps them to a commit', () => {
    const matches = matchSerials(serials, company, []);
    const lines = buildReviewLines(matches, { brand: 'Apple', model: 'MacBook Pro 14', itemType: 'Laptop' });
    expect(lines[0]).toMatchObject({ action: 'link', itemId: 'a' });
    expect(lines[0]?.newItem.name).toBe('Apple MacBook Pro 14');
    expect(lines[2]).toMatchObject({ action: 'create' });
    const commit = linesToCommit(lines);
    expect(commit[0]).toMatchObject({ action: 'link', itemId: 'a', linkSource: 'auto_serial' });
    expect(commit[1]).toMatchObject({ action: 'link', itemId: 'b', linkSource: 'possible_match' });
    expect(commit[2]).toMatchObject({ action: 'create', newItem: { serial: 'ZZZ99999' } });
  });
});

describe('suggestEmployee', () => {
  const emp = (id: string, name: string, nationalId = '') => ({ id, companyId: 'co-1', name, employeeNumber: '', email: '', phone: '', nationalId, department: '', position: '', managerName: '', managerNumber: '', positionAr: '', departmentNumber: '', job: '', status: 'active' as const, joinedOn: null, leftOn: null, hrInactive: false, hrInactiveOn: null, createdAt: '', updatedAt: '' });
  const people = [emp('1', 'Areej Al-Mutlaq', '1098765432'), emp('2', 'Anas Al-Tamimi')];

  it('prefers the national ID, then the name', () => {
    expect(suggestEmployee({ id: '1098765432', name: 'Someone Else' }, people)?.id).toBe('1');
    expect(suggestEmployee({ name: 'anas al-tamimi' }, people)?.id).toBe('2');
    expect(suggestEmployee({ name: 'Areej Mutlaq' }, people)?.id).toBe('1');
    expect(suggestEmployee({ name: 'Nobody Here' }, people)).toBeUndefined();
  });
});
