import { describe, expect, it } from 'vitest';
import type { Employee } from '@/data/types';
import { buildOrgTree, findManager, type OrgNode } from './org-tree';

let n = 0;
const person = (companyId: string, name: string, managerName = '', department = 'General', extra: Partial<Employee> = {}): Employee => ({
  id: `e-${++n}`, companyId, name, employeeNumber: `ZZE${String(n).padStart(4, '0')}`, email: '', phone: '', nationalId: '', department, position: `${department} role`,
  managerName, managerNumber: '', positionAr: '', departmentNumber: '', job: '', status: 'active', joinedOn: null, leftOn: null, hrInactive: false, hrInactiveOn: null, createdAt: '', updatedAt: '', ...extra,
});
const shape = (node: OrgNode): unknown => (node.children.length ? { [node.name]: node.children.map(shape) } : node.name);

describe('the organisation tree of a company', () => {
  it('puts a manager above the people who report to him, even in another department, with the size of each branch', () => {
    const people = [
      person('masar', 'Head Person', '', 'Management'),
      person('masar', 'Finance Lead', 'Head Person', 'Finance'),
      person('masar', 'Accountant', 'Finance Lead', 'Finance'),
      person('masar', 'Events Lead', 'Head Person', 'Events'),
      person('masar', 'Coordinator', 'Events Lead', 'Events'),
      person('masar', 'Designer', 'Finance Lead', 'Creative'),
    ];
    const tree = buildOrgTree(people, people);
    expect(tree.roots.map(shape)).toEqual([{ 'Head Person': [{ 'Events Lead': ['Coordinator'] }, { 'Finance Lead': ['Designer', 'Accountant'] }] }]);
    expect(tree.roots[0]!.size).toBe(5);
    expect(tree.unplaced).toEqual([]);
  });

  it('sets apart whoever has no manager and nobody under him', () => {
    const people = [person('nukhbawi', 'Top', ''), person('nukhbawi', 'Under', 'Top'), person('nukhbawi', 'Alone', '')];
    const tree = buildOrgTree(people, people);
    expect(tree.roots.map((r) => r.name)).toEqual(['Top']);
    expect(tree.unplaced.map((e) => e.name)).toEqual(['Alone']);
  });

  it('keeps each company to its own people: a manager of two companies leads only this company\'s team here', () => {
    const masar = [person('masar', 'Group Head', '', 'Management'), person('masar', 'Masar Staff', 'Group Head', 'Events')];
    const nukhbawi = [person('nukhbawi', 'Nukhbawi Analyst', 'Group Head', 'Finance'), person('nukhbawi', 'Nukhbawi Junior', 'Nukhbawi Analyst', 'Finance'), person('nukhbawi', 'Nukhbawi Other', '', 'IT')];
    const everyone = [...masar, ...nukhbawi];
    const inMasar = buildOrgTree(masar, everyone);
    expect(inMasar.roots.map(shape)).toEqual([{ 'Group Head': ['Masar Staff'] }]);
    const inNukhbawi = buildOrgTree(nukhbawi, everyone);
    expect(inNukhbawi.roots.map(shape)).toEqual([{ 'Group Head': [{ 'Nukhbawi Analyst': ['Nukhbawi Junior'] }] }]);
    expect(inNukhbawi.roots[0]).toMatchObject({ outside: true, department: 'Management', employee: { companyId: 'masar' } });
    expect(inNukhbawi.unplaced.map((e) => e.name)).toEqual(['Nukhbawi Other']);
  });

  it('follows the chain of managers across the companies up to the top: only someone with no manager anywhere is a root', () => {
    const top = person('group', 'Group Top', '', 'Management', { employeeNumber: 'ZZG0001' });
    const rakeez = [
      person('rakeez', 'Rakeez Manager', 'Group Top', 'Sales', { employeeNumber: 'ZZT0001', managerNumber: 'ZZG0001' }),
      person('rakeez', 'Rakeez Staff', 'Rakeez Manager', 'Sales', { managerNumber: 'ZZT0001' }),
    ];
    const nukhbawi = [
      person('nukhbawi', 'Nukhbawi Head', 'Group Top', 'Finance', { employeeNumber: 'ZZF0001', managerNumber: 'ZZG0001' }),
      person('nukhbawi', 'Nukhbawi Clerk', 'Nukhbawi Head', 'Finance', { managerNumber: 'ZZF0001' }),
      person('nukhbawi', 'Nukhbawi Seller', 'Rakeez Manager', 'Sales', { managerNumber: 'ZZT0001' }),
    ];
    const tree = buildOrgTree(nukhbawi, [top, ...rakeez, ...nukhbawi]);
    expect(tree.roots.map(shape)).toEqual([{ 'Group Top': [{ 'Nukhbawi Head': ['Nukhbawi Clerk'] }, { 'Rakeez Manager': ['Nukhbawi Seller'] }] }]);
    expect(tree.roots[0]).toMatchObject({ outside: true, employee: { companyId: 'group' } });
    expect(tree.roots[0]!.children.map((c) => [c.name, c.outside, c.employee?.companyId])).toEqual([['Nukhbawi Head', false, 'nukhbawi'], ['Rakeez Manager', true, 'rakeez']]);
    expect(tree.placed).toBe(3);
    expect(tree.unplaced).toEqual([]);
  });

  it('heads a loop that runs through another company with one of the people in it', () => {
    const rakeez = [person('rakeez', 'Rakeez First', 'Rakeez Second'), person('rakeez', 'Rakeez Second', 'Rakeez First')];
    const nukhbawi = [person('nukhbawi', 'Nukhbawi Member', 'Rakeez First')];
    const tree = buildOrgTree(nukhbawi, [...rakeez, ...nukhbawi]);
    expect(tree.roots.map(shape)).toEqual([{ 'Rakeez First': ['Nukhbawi Member', 'Rakeez Second'] }]);
  });

  it('matches the manager\'s name without case or extra spaces, and a manager who left is still above his people', () => {
    const left = person('lamsa', 'Former Manager', '', 'Sales', { status: 'left' });
    const people = [person('lamsa', 'Sales Rep', 'former  MANAGER ', 'Sales')];
    const tree = buildOrgTree(people, [left, ...people]);
    expect(tree.roots.map(shape)).toEqual([{ 'Former Manager': ['Sales Rep'] }]);
    expect(tree.roots[0]).toMatchObject({ outside: true, employee: { status: 'left' } });
  });

  it('places people whose managers report to one another in a loop, and treats being one\'s own manager as none', () => {
    const people = [person('rakeez', 'First', 'Second'), person('rakeez', 'Second', 'First'), person('rakeez', 'Self', 'Self')];
    const tree = buildOrgTree(people, people);
    expect(tree.roots.map(shape)).toEqual([{ First: ['Second'] }]);
    expect(tree.unplaced.map((e) => e.name)).toEqual(['Self']);
  });

  it('finds the manager by personnel number, so two people of the same name each lead their own team', () => {
    const first = person('lamsa', 'Same Name', '', 'Sales', { employeeNumber: 'ZZP0100' });
    const second = person('lamsa', 'Same Name', '', 'Media', { employeeNumber: 'ZZP0200' });
    const people = [first, second, person('lamsa', 'Sales Rep', 'Same Name', 'Sales', { managerNumber: 'ZZP0100' }), person('lamsa', 'Media Buyer', 'Same Name', 'Media', { managerNumber: 'zzp 0200' })];
    const tree = buildOrgTree(people, people);
    expect(tree.roots.map((r) => [r.department, r.children.map((c) => c.name)])).toEqual([['Sales', ['Sales Rep']], ['Media', ['Media Buyer']]]);
  });

  it('places a manager of another company by number, and treats being one\'s own manager by number as none', () => {
    const head = person('masar', 'Group Head', '', 'Management', { employeeNumber: 'ZZM0001' });
    const people = [person('nukhbawi', 'Nukhbawi Analyst', 'Someone Else', 'Finance', { managerNumber: 'ZZM0001' }), person('nukhbawi', 'Self', 'Other Name', 'IT', { employeeNumber: 'ZZF0007', managerNumber: 'ZZF0007' })];
    const tree = buildOrgTree(people, [head, ...people]);
    expect(tree.roots.map(shape)).toEqual([{ 'Group Head': ['Nukhbawi Analyst'] }]);
    expect(tree.roots[0]).toMatchObject({ outside: true, employee: { companyId: 'masar' } });
    expect(tree.unplaced.map((e) => e.name)).toEqual(['Self']);
  });

  it('falls back to the manager\'s name when no personnel number is known', () => {
    const people = [person('rakeez', 'Lead'), person('rakeez', 'Member', 'Lead', 'General', { managerNumber: '' })];
    expect(buildOrgTree(people, people).roots.map(shape)).toEqual([{ Lead: ['Member'] }]);
  });
});

describe('the manager of an employee', () => {
  it("is found by personnel number, in the employee's own company first, whatever the name says", () => {
    const masar = person('masar', 'Masar Head', '', 'Management', { employeeNumber: 'ZZX0001' });
    const nukhbawi = person('nukhbawi', 'Nukhbawi Head', '', 'Management', { employeeNumber: 'ZZX0001' });
    const member = person('nukhbawi', 'Member', 'Masar Head', 'IT', { managerNumber: 'zzx 0001' });
    expect(findManager(member, [masar, nukhbawi, member])).toBe(nukhbawi);
    expect(findManager(member, [masar, member])).toBe(masar);
    expect(findManager({ ...member, managerNumber: 'ZZX0999' }, [masar, nukhbawi, member])).toBeNull();
  });

  it("is found by name only while there is no manager's number, and only when one person has the name", () => {
    const lead = person('rakeez', 'Team Lead');
    const twin = person('lamsa', 'Team Lead');
    const member = person('rakeez', 'Member', 'team  lead');
    expect(findManager(member, [lead, twin, member])).toBe(lead);
    expect(findManager(member, [twin, member])).toBe(twin);
    expect(findManager(member, [lead, { ...lead, id: 'other' }, member])).toBeNull();
    expect(findManager({ ...member, managerName: '' }, [lead, member])).toBeNull();
  });
});
