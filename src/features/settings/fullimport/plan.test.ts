import { describe, expect, it } from 'vitest';
import type { ImportApi } from '@/data/source';
import type { Company } from '@/data/types';
import { SHEET_COLUMNS, parseWorkbook } from './parse';
import { buildPlan } from './plan';
import { groupSkipped, runImport, skippedRows } from './run';

const company = (id: string, name: string): Company => ({ id, name, code: name.toUpperCase(), color: '#000000', sortOrder: 1, logoPath: null, legalName: '' });
const COMPANIES = [company('co-p', 'Lamsa'), company('co-f', 'Nukhbawi')];

const employee = (number: string, name: string, companyName: string) => [number, name, companyName, '', '+966500000000', '1010101010', 'Designer', 'مصمم', '4010', 'Design', 'Designer', '2024-01-15', 'Manager'];
const item = (companyName: string, serial: string, type: string, status: string, pn = '', doc = '', date = '2024-05-12', condition = 'Used', rating = '') =>
  [companyName, serial, type === 'Mouse' ? 'Accessory' : 'Device', type, 'Apple', type === 'Mouse' ? 'Magic Mouse' : 'MacBook Air 13" M3', 'Silver', condition, rating, status, pn, doc, date, ''];

function workbook(items: string[][], documents = [['Lamsa - A - 2024-05-12.pdf', 'Lamsa', 'P1', '2024-05-12']], employees = [employee('P1', 'Dalia', 'Lamsa'), employee('P1', 'Lama', 'Nukhbawi')]) {
  return {
    Employees: [SHEET_COLUMNS.Employees, ...employees],
    Items: [SHEET_COLUMNS.Items, ...items],
    Documents: [SHEET_COLUMNS.Documents, ...documents],
  };
}
const ARCHIVE = ['Signed copies/Lamsa/Lamsa - A - 2024-05-12.pdf', 'Signed copies/Lamsa/extra.pdf'];
const plan = (sheets: ReturnType<typeof workbook>, archive = ARCHIVE) => buildPlan(parseWorkbook(sheets), COMPANIES, archive);

describe('full import: reading the workbook', () => {
  it('maps every column and keeps the phone and the rating exactly as written', () => {
    const parsed = parseWorkbook(workbook([item('Lamsa', 'S1', 'Laptop', 'Assigned', 'P1', 'Lamsa - A - 2024-05-12.pdf', '2024-05-12', 'New', 'Good')]));
    expect(parsed.problems).toEqual([]);
    expect(parsed.employees[0]?.input).toMatchObject({ employeeNumber: 'P1', name: 'Dalia', phone: '+966500000000', nationalId: '1010101010', position: 'Designer', positionAr: 'مصمم', departmentNumber: '4010', department: 'Design', job: 'Designer', joinedOn: '2024-01-15' });
    expect(parsed.items[0]).toMatchObject({ status: 'assigned', ackCondition: 'new', input: { kind: 'device', category: 'Laptop', name: 'MacBook Air 13" M3', model: 'MacBook Air 13" M3', serial: 'S1', condition: 'used', rating: 'Good', color: 'Silver' } });
    expect(parseWorkbook(workbook([item('Lamsa', '', 'Mouse', 'In stock')])).items[0]?.input).toMatchObject({ kind: 'accessory', category: 'Mouse', name: 'Magic Mouse', condition: 'used', serial: null, rating: '' });
    const noModel = item('Lamsa', 'S9', 'Monitor', 'In stock').map((cell, i) => (i === 5 ? '' : cell));
    expect(parseWorkbook(workbook([noModel])).items[0]?.input).toMatchObject({ category: 'Monitor', name: 'Monitor', model: '' });
  });

  it('reports a missing sheet or column and rows it cannot read', () => {
    expect(parseWorkbook({ Employees: [SHEET_COLUMNS.Employees] }).problems.map((p) => p.reason)).toEqual(expect.arrayContaining(['The workbook has no sheet named Items.', 'The workbook has no sheet named Documents.']));
    const bad = parseWorkbook(workbook([item('Lamsa', 'S1', 'Laptop', 'Lost'), item('Lamsa', 'S2', 'Laptop', 'Assigned', 'P1', 'x.pdf', '12/05/2024')]));
    expect(bad.items).toHaveLength(0);
    expect(bad.problems.map((p) => p.reason)).toEqual(['Status "Lost" is not Assigned, Assigned (no document), On hold (legacy), In stock or Unpaid stock.', 'Date "12/05/2024" is not a date (YYYY-MM-DD).']);
  });
});

describe('full import: the plan', () => {
  it('keeps the same personnel number in two companies as two employees', () => {
    const p = plan(workbook([]));
    expect(p.employees.map((e) => [e.companyId, e.input.name])).toEqual([['co-p', 'Dalia'], ['co-f', 'Lama']]);
  });

  it('puts assigned items under their signed document, found in the zip whatever its folder', () => {
    const p = plan(workbook([
      item('Lamsa', 'S1', 'Laptop', 'Assigned', 'P1', 'Lamsa - A - 2024-05-12.pdf'),
      item('Lamsa', '', 'Mouse', 'Assigned', 'P1', 'Lamsa - A - 2024-05-12.pdf'),
      item('Lamsa', '', 'Mouse', 'Assigned', 'P1', 'Lamsa - A - 2024-05-12.pdf'),
    ]));
    expect(p.signed).toHaveLength(1);
    expect(p.signed[0]).toMatchObject({ archiveEntry: 'Signed copies/Lamsa/Lamsa - A - 2024-05-12.pdf', document: { companyId: 'co-p', employeeNumber: 'P1', issuedOn: '2024-05-12', signed: true, sourceFile: 'Lamsa - A - 2024-05-12.pdf' } });
    expect(p.signed[0]?.document.items.map((i) => i.ordinal)).toEqual([1, 1, 2]);
    expect(p.unusedFiles).toBe(1);
    expect(p.problems).toEqual([]);
  });

  it('groups on-hold items into one pending legacy form per employee and date, and leaves out a group of more than five', () => {
    const six = Array.from({ length: 6 }, (_, i) => item('Lamsa', `H${i}`, 'Laptop', 'On hold (legacy)', 'P1', '', '2023-01-01'));
    const p = plan(workbook([
      item('Lamsa', 'A1', 'Laptop', 'On hold (legacy)', 'P1', '', '2024-09-20'), item('Lamsa', 'A2', 'Mouse', 'On hold (legacy)', 'P1', '', '2024-09-20'),
      item('Lamsa', 'B1', 'Laptop', 'On hold (legacy)', 'P1', '', '2024-10-01'), ...six,
    ]));
    expect(p.pending.map((d) => [d.document.issuedOn, d.document.items.length, d.document.signed])).toEqual([['2024-09-20', 2, false], ['2024-10-01', 1, false]]);
    expect(p.problems.map((x) => x.reason)).toEqual([expect.stringContaining('6 items share this employee and date')]);
    expect(p.summary.find((s) => s.company === 'Lamsa')).toMatchObject({ onHold: 3, pendingDocuments: 2 });
  });

  it('lets a stock item have no company, and explains every row it leaves out', () => {
    const p = plan(workbook([
      item('', 'N1', 'Laptop', 'In stock'), item('Lamsa', 'N2', 'Laptop', 'In stock'), item('Nowhere', 'N3', 'Laptop', 'In stock'),
      item('Lamsa', 'N2', 'Laptop', 'In stock'), item('Lamsa', 'Z1', 'Laptop', 'Assigned', 'P1', 'missing.pdf'),
    ], [['Lamsa - A - 2024-05-12.pdf', 'Lamsa', 'P1', '2024-05-12'], ['Not in zip.pdf', 'Lamsa', 'P1', '2024-05-12']]));
    expect(p.stock.map((s) => s.item.companyId)).toEqual([null, 'co-p']);
    expect(p.summary.map((s) => [s.company, s.inStock])).toEqual([['Lamsa', 1], ['Nukhbawi', 0], ['No company', 1]]);
    expect(p.problems.map((x) => [x.sheet, x.reason])).toEqual([
      ['Items', 'Serial N2 appears more than once in the file.'],
      ['Documents', 'The PDF was not found in the zip.'],
      ['Items', 'Company "Nowhere" was not found.'],
      ['Items', 'Its signed document "missing.pdf" is not imported (see the Documents sheet).'],
    ]);
  });
});

describe('full import: items held with no acknowledgement', () => {
  const held = (serial: string, type = 'Laptop', date = '2024-05-12') => item('Lamsa', serial, type, 'Assigned (no document)', 'P1', '', date);

  it('plans them on their own, counted in their own column, and needs the Signed document cell empty', () => {
    const p = plan(workbook([held('X1'), held('', 'Mouse'), held('', 'Mouse'), item('Lamsa', 'X2', 'Laptop', 'Assigned (no document)', 'P1', 'Lamsa - A - 2024-05-12.pdf')]));
    expect(p.unsigned.map((u) => [u.item.companyId, u.item.employeeNumber, u.item.assignedOn, u.item.input.serial, u.item.ordinal])).toEqual([
      ['co-p', 'P1', '2024-05-12', 'X1', 1], ['co-p', 'P1', '2024-05-12', null, 1], ['co-p', 'P1', '2024-05-12', null, 2],
    ]);
    expect(p.summary.find((s) => s.company === 'Lamsa')).toMatchObject({ noDocument: 3, assigned: 0, onHold: 0 });
    expect(p.problems.map((x) => x.reason)).toEqual(['An item with status Assigned (no document) must have an empty Signed document.']);
    expect(p.signed[0]?.document.items).toEqual([]);
  });

  it('counts identical items without a serial per holder and date, whatever stands behind them', () => {
    const p = plan(workbook([
      item('Lamsa', '', 'Mouse', 'Assigned', 'P1', 'Lamsa - A - 2024-05-12.pdf'), item('Lamsa', '', 'Mouse', 'On hold (legacy)', 'P1', '', '2024-05-12'), held('', 'Mouse'),
    ]));
    expect([p.signed[0]?.document.items[0]?.ordinal, p.pending[0]?.document.items[0]?.ordinal, p.unsigned[0]?.item.ordinal]).toEqual([1, 2, 3]);
  });

  it('reports how many were created, and leaves an existing item as it is', async () => {
    const p = plan(workbook([held('X1'), held('X2'), held('X3')]));
    const answers = [{ created: true, reason: null }, { created: false, reason: null }, { created: false, reason: 'the item already exists and is in stock' }];
    const source: ImportApi = {
      begin: async () => 1,
      finish: async () => undefined,
      employees: async (rows) => ({ created: rows.length, updated: 0, unchanged: 0 }),
      legacyDocument: async () => { throw new Error('not expected'); },
      assignedItem: async () => answers.shift() ?? { created: false, reason: null },
      stockItem: async () => ({ created: true }),
    };
    const report = await runImport({ ...p, signed: [] }, null, source, () => {});
    expect(report.Items).toMatchObject({ created: 1, noDocument: 1 });
    expect(groupSkipped(report.Items.skipped).map((g) => [g.reason, g.rows])).toEqual([['Already imported', 1], ['Left as it is: the item already exists and is in stock', 1]]);
  });
});

describe('full import: the result report', () => {
  it('counts skipped rows, not report lines, when a second run finds everything in place', async () => {
    const p = plan(workbook([
      item('Lamsa', 'S1', 'Laptop', 'Assigned', 'P1', 'Lamsa - A - 2024-05-12.pdf'), item('Lamsa', 'S2', 'Laptop', 'Assigned', 'P1', 'Lamsa - A - 2024-05-12.pdf'),
      item('Lamsa', 'N1', 'Laptop', 'In stock'),
    ]));
    const already: ImportApi = {
      begin: async () => 1,
      finish: async () => undefined,
      employees: async (rows) => ({ created: 0, updated: 0, unchanged: rows.length }),
      legacyDocument: async (d) => ({ formId: 'f', number: 'LAMSA-LG-2024-0001', formCreated: false, itemsCreated: 0, itemsLinked: 0, itemsExisting: d.items.length, skipped: [] }),
      assignedItem: async () => ({ created: false, reason: null }),
      stockItem: async () => ({ created: false }),
    };
    const report = await runImport(p, { entries: ARCHIVE, read: () => new Blob(['%PDF']) }, already, () => {});
    expect([skippedRows(report.Employees.skipped), skippedRows(report.Documents.skipped), skippedRows(report.Items.skipped)]).toEqual([2, 1, 3]);
    expect(groupSkipped(report.Items.skipped)).toEqual([{ reason: 'Already imported', rows: 3, items: ['2 on LAMSA-LG-2024-0001', expect.stringContaining('N1')] }]);
  });
});

describe('full import: Unpaid stock', () => {
  const unpaid = (serial: string, supplier: string, companyName = '') => [...item(companyName, serial, 'Laptop', 'Unpaid stock', '', '', '', ''), supplier];

  it('reads a workbook without the Supplier column as before', () => {
    const sheets = workbook([item('Lamsa', 'S1', 'Laptop', 'In stock')]);
    const old = { ...sheets, Items: sheets.Items.map((cells) => cells.slice(0, 14)) };
    const parsed = parseWorkbook(old);
    expect(parsed.problems).toEqual([]);
    expect(parsed.items[0]).toMatchObject({ status: 'in_stock', supplier: '' });
  });

  it('puts an Unpaid stock row in Unpaid stock as New with its supplier, whatever its Condition and Date say', () => {
    const parsed = parseWorkbook(workbook([unpaid('U1', 'Northgate Devices')]));
    expect(parsed.problems).toEqual([]);
    expect(parsed.items[0]).toMatchObject({ status: 'unpaid_stock', supplier: 'Northgate Devices', ackCondition: 'new', input: { condition: 'new', serial: 'U1' } });
    const p = plan(workbook([unpaid('U1', 'Northgate Devices'), unpaid('', 'Northgate Devices'), unpaid('', 'Northgate Devices'), item('', 'N1', 'Laptop', 'In stock')]));
    expect(p.stock.map((s) => [s.item.companyId, s.item.supplier, s.item.ordinal])).toEqual([[null, 'Northgate Devices', 1], [null, 'Northgate Devices', 1], [null, 'Northgate Devices', 2], [null, null, 1]]);
    expect(p.summary.map((s) => [s.company, s.inStock])).toEqual([['Lamsa', 0], ['Nukhbawi', 0], ['Unpaid stock', 3], ['No company', 1]]);
  });

  it('leaves out an Unpaid stock row that names a company or no supplier', () => {
    const parsed = parseWorkbook(workbook([unpaid('U1', 'Northgate Devices', 'Lamsa'), unpaid('U2', '')]));
    expect(parsed.items).toHaveLength(0);
    expect(parsed.problems.map((p) => p.reason)).toEqual(['An Unpaid stock item must have an empty Company.', 'An Unpaid stock item needs a Supplier.']);
  });
});
