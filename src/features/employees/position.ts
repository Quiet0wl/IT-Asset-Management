import type { Employee } from '@/data/types';
import { localValue } from '@/i18n/values';

export const shownPosition = (employee: Pick<Employee, 'position' | 'positionAr'>): string => localValue(employee.position, employee.positionAr);

export const positionKey = (employee: Pick<Employee, 'position' | 'positionAr'>): string => employee.position.trim() || employee.positionAr.trim();
