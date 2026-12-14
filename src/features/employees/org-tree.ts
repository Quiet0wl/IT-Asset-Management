import type { Employee } from '@/data/types';
import { personnelOrder } from '@/lib/personnel';

export interface OrgNode {
  key: string;
  name: string;
  position: string;
  department: string;
  employee: Employee | null;
  outside: boolean;
  children: OrgNode[];
  size: number;
}

export interface OrgTree {
  roots: OrgNode[];
  unplaced: Employee[];
  placed: number;
}

export const nameKey = (name: string): string => name.trim().replace(/\s+/g, ' ').toLowerCase();
export const numberKey = (number: string): string => number.replace(/\s/g, '').toUpperCase();

export function findManager(of: Pick<Employee, 'companyId' | 'managerName' | 'managerNumber'>, everyone: Employee[]): Employee | null {
  const number = numberKey(of.managerNumber);
  const name = nameKey(of.managerName);
  if (!number && !name) return null;
  const matches = everyone.filter((e) => (number ? numberKey(e.employeeNumber) === number : nameKey(e.name) === name));
  const own = matches.filter((e) => e.companyId === of.companyId);
  const first = (list: Employee[]) => list.find((e) => e.status === 'active') ?? list[0];
  if (number) return first(own) ?? first(matches) ?? null;
  const named = own.length ? own : matches;
  return named.length === 1 ? named[0]! : null;
}

const byPersonnel = (a: Employee, b: Employee) => personnelOrder(a.employeeNumber).localeCompare(personnelOrder(b.employeeNumber)) || a.name.localeCompare(b.name);
const byDepartmentThenName = (a: OrgNode, b: OrgNode) =>
  a.department.localeCompare(b.department) || (b.size > 0 ? 1 : 0) - (a.size > 0 ? 1 : 0) || a.name.localeCompare(b.name);

function grouped(list: Employee[], key: (e: Employee) => string): Map<string, Employee[]> {
  const groups = new Map<string, Employee[]>();
  for (const e of list) {
    const k = key(e);
    if (k) groups.set(k, [...(groups.get(k) ?? []), e]);
  }
  return groups;
}

export function buildOrgTree(people: Employee[], everyone: Employee[]): OrgTree {
  const ordered = [...people].sort(byPersonnel);
  const own = new Set(ordered.map((e) => e.id));
  const sorted = [...everyone].sort(byPersonnel);
  const byNumber = grouped(sorted, (e) => numberKey(e.employeeNumber));
  const byName = grouped(sorted, (e) => nameKey(e.name));

  const base = new Map<string, Omit<OrgNode, 'children' | 'size' | 'key'>>();
  const person = (e: Employee) => ({ name: e.name, position: e.position, department: e.department, employee: e, outside: !own.has(e.id) });
  for (const e of ordered) base.set(e.id, person(e));

  const managerOf = new Map<string, string>();
  const reports = new Map<string, string[]>();
  const chain = [...ordered];
  for (const e of chain) {
    const number = numberKey(e.managerNumber);
    const name = nameKey(e.managerName);
    if (number ? number === numberKey(e.employeeNumber) : !name || name === nameKey(e.name)) continue;
    const matches = ((number ? byNumber.get(number) : byName.get(name)) ?? []).filter((m) => m.id !== e.id);
    const active = matches.filter((m) => m.status === 'active');
    const manager = active.find((m) => m.companyId === e.companyId) ?? active[0] ?? matches[0];
    const key = manager?.id ?? (number ? `number:${number}` : `name:${name}`);
    if (!base.has(key)) {
      base.set(key, manager ? person(manager) : { name: e.managerName.trim(), position: '', department: '', employee: null, outside: true });
      if (manager) chain.push(manager);
    }
    managerOf.set(e.id, key);
    reports.set(key, [...(reports.get(key) ?? []), e.id]);
  }

  const placed = new Set<string>();
  const node = (key: string): OrgNode => {
    placed.add(key);
    const children = (reports.get(key) ?? []).filter((k) => !placed.has(k)).map(node);
    children.sort(byDepartmentThenName);
    return { key, ...base.get(key)!, children, size: children.reduce((n, c) => n + 1 + c.size, 0) };
  };

  const roots: OrgNode[] = [];
  for (const key of base.keys()) if (!managerOf.has(key) && reports.has(key)) roots.push(node(key));
  for (const key of base.keys()) {
    if (placed.has(key) || !managerOf.has(key)) continue;
    const seen = new Set<string>();
    let head = key;
    while (!seen.has(head)) {
      seen.add(head);
      head = managerOf.get(head)!;
    }
    roots.push(node(head));
  }

  roots.sort((a, b) => b.size - a.size || a.name.localeCompare(b.name));
  const unplaced = ordered.filter((e) => !placed.has(e.id));
  return { roots, unplaced, placed: ordered.length - unplaced.length };
}
