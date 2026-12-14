import type { Employee } from '@/data/types';
import type { DynamicsData } from '../supabase/functions/dynamics-sync/employees.ts';

const DEPARTMENT_NUMBER: Record<string, string> = {
  'Information Technology': '4050', Marketing: '4030', Sales: '4060', Finance: '4070', 'Human Resources': '4080',
  Operations: '4090', Administration: '4100', Production: '4020', Media: '4040',
};
const ENDED: Record<string, string> = { 'Areej Al-Mutlaq': '2026-11-26T00:00:00Z' };
const GONE = new Set(['Nouf Al-Shammari']);
const CHANGED: Record<string, Partial<Employee>> = { 'Mansour Al-Qadi': { position: 'Senior Accountant' }, 'Dima Al-Shehri': { phone: '+966500000122' } };
const FOREVER = '2154-12-31T23:59:59Z';

const moment = (date: string | null) => (date ? `${date}T00:00:00Z` : null);

export function sampleDynamics(employees: Employee[], code: string): DynamicsData {
  const people = employees.filter((e) => !GONE.has(e.name)).map((e) => ({ ...e, ...CHANGED[e.name] }));
  const newcomer = { ...people[0]!, name: 'Wejdan Al-Asmari', employeeNumber: 'P-0150', position: 'Data Analyst', department: 'Information Technology', departmentNumber: '', job: 'Analyst', managerName: 'Waleed Al-Saif', email: 'wejdan.al-asmari@example.com', phone: '+966500000150', joinedOn: '2026-11-23', status: 'active' as const, leftOn: null };
  const all = [...people, newcomer];
  const positionOf = (e: Employee) => `POS-${e.employeeNumber}`;
  const departmentOf = (e: Employee) => e.departmentNumber || DEPARTMENT_NUMBER[e.department] || '';
  return {
    employees: [
      ...all.map((e) => ({
        PersonnelNumber: e.employeeNumber, Name: e.name, EmploymentLegalEntityId: code, PrimaryContactEmail: e.email, PrimaryContactPhone: e.phone,
        EmploymentStartDate: moment(e.joinedOn), EmploymentEndDate: ENDED[e.name] ?? (e.leftOn ? moment(e.leftOn) : FOREVER),
      })),
      { PersonnelNumber: 'P-0900', Name: 'Consultant Sample', EmploymentLegalEntityId: 'CONS', EmploymentStartDate: moment('2025-01-01'), EmploymentEndDate: FOREVER },
      { PersonnelNumber: '9999', Name: 'Placeholder', EmploymentLegalEntityId: code, EmploymentStartDate: moment('2025-01-01'), EmploymentEndDate: FOREVER },
    ],
    assignments: all.map((e) => ({ PositionId: positionOf(e), PersonnelNumber: e.employeeNumber, IsPrimaryPosition: 'Yes', ValidFrom: moment('2020-01-01'), ValidTo: FOREVER })),
    positions: all.map((e) => ({ PositionId: positionOf(e), Description: e.position, DepartmentNumber: departmentOf(e), JobId: e.job, ValidFrom: moment('2020-01-01'), ValidTo: FOREVER })),
    hierarchies: all.flatMap((e) => {
      const manager = all.find((m) => m.name === e.managerName);
      return manager ? [{ PositionId: positionOf(e), ParentPositionId: positionOf(manager), HierarchyTypeName: 'Line', ValidFrom: moment('2020-01-01'), ValidTo: FOREVER }] : [];
    }),
    departments: Object.entries(DEPARTMENT_NUMBER).map(([name, number]) => ({ OperatingUnitNumber: number, Name: name })),
  };
}
