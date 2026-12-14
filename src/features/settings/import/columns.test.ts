import { describe, expect, it } from 'vitest';
import { detectColumns, EMPLOYEE_COLUMNS, ITEM_COLUMNS, rowsToEmployees, rowsToItems, toIsoDate } from './columns';

describe('detectColumns', () => {
  it('maps the HR export headers to employee fields and ignores nothing by accident', () => {
    const headers = ['Personnel number', 'Worker', 'Company', 'Email address', 'Phone', 'Number', 'Position description', 'DepartmentName', 'Employment start date', 'Manager name'];
    const map = detectColumns(headers, EMPLOYEE_COLUMNS);
    expect(map).toEqual({ employeeNumber: 0, name: 1, company: 2, email: 3, phone: 4, nationalId: 5, position: 6, department: 7, joinedOn: 8, managerName: 9 });
  });

  it('maps messy HR headers to employee fields', () => {
    const headers = ['#', 'Employee Name (English)', 'Email Address', 'Mobile Number', 'ID Number', 'Department Name', 'Position Description', 'Joining Date', 'Remarks'];
    const map = detectColumns(headers, EMPLOYEE_COLUMNS);
    expect(map).toMatchObject({ name: 1, email: 2, phone: 3, nationalId: 4, department: 5, position: 6, joinedOn: 7, company: -1, managerName: -1 });
  });

  it('maps inventory headers and never uses one column twice', () => {
    const map = detectColumns(['Device', 'Serial Number', 'Processor', 'Brand', 'Assigned To', 'Condition'], ITEM_COLUMNS);
    expect(map).toMatchObject({ name: 0, serial: 1, specs: 2, brand: 3 });
    expect(new Set(Object.values(map).filter((v) => v >= 0)).size).toBe(4);
  });
});

describe('row conversion', () => {
  it('converts HR rows, keeps leading zeros, reads Excel dates and the company column', () => {
    const headers = ['Personnel number', 'Worker', 'Company', 'Email address', 'Phone', 'Number', 'Position description', 'DepartmentName', 'Employment start date', 'Manager name'];
    const map = detectColumns(headers, EMPLOYEE_COLUMNS);
    const rows = [
      ['000123', 'Areej Al-Mutlaq', 'Lamsa', 'sara@example.com', '0501234567', '1098765432', 'IT Manager', 'Information Technology', '45000', 'Waleed Al-Saif'],
      ['', '', '', '', '', '', '', '', '', ''],
      ['', 'Total', '', '', '', '', '', '', '', ''],
    ];
    const out = rowsToEmployees(rows, map);
    expect(out).toHaveLength(1);
    expect(out[0]).toEqual({
      company: 'Lamsa',
      input: { name: 'Areej Al-Mutlaq', employeeNumber: '000123', email: 'sara@example.com', phone: '0501234567', nationalId: '1098765432', position: 'IT Manager', department: 'Information Technology', joinedOn: '2023-03-15', managerName: 'Waleed Al-Saif' },
    });
  });

  it('guesses accessories from the name and imports every item as Used', () => {
    const out = rowsToItems([['Magic Mouse', 'MM1'], ['MacBook Air', 'C02']], { name: 0, serial: 1, kind: -1, category: -1, brand: -1, model: -1, specs: -1, notes: -1 }, 'device');
    expect(out[0]?.input).toMatchObject({ kind: 'accessory', category: 'Mouse', condition: 'used' });
    expect(out[1]?.input).toMatchObject({ kind: 'device', condition: 'used' });
  });

  it('parses Excel serial dates', () => {
    expect(toIsoDate('45000')).toBe('2023-03-15');
    expect(toIsoDate('12/03/2024')).toBe('2024-03-12');
    expect(toIsoDate('2026-01-05')).toBe('2026-01-05');
    expect(toIsoDate('abc')).toBeNull();
  });
});
