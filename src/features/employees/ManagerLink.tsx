import { Link } from 'react-router';
import type { Employee } from '@/data/types';
import { findManager } from './org-tree';

export function ManagerLink({ employee, employees }: { employee: Pick<Employee, 'companyId' | 'managerName' | 'managerNumber'>; employees: Employee[] }) {
  const manager = findManager(employee, employees);
  return manager ? <Link to={`/employees/${manager.id}`}>{employee.managerName}</Link> : <>{employee.managerName}</>;
}
