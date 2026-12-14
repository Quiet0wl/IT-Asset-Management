import { useCallback, useMemo } from 'react';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { useScope } from '@/app/providers/CompanyProvider';
import type { Assignment, CustodyForm, CustodyItem, Employee, Item, MaintenanceCase } from './types';
import { useDataSource } from './DataSourceContext';
import { keys } from './keys';

export function useEmployees(companyId: string) {
  const source = useDataSource();
  return useQuery({ queryKey: keys.employees(companyId), queryFn: () => source.employees.list(companyId) });
}

export function useItems(companyId: string) {
  const source = useDataSource();
  return useQuery({ queryKey: keys.items(companyId), queryFn: () => source.items.list(companyId) });
}

export function useItemsWithoutCompany() {
  const source = useDataSource();
  return useQuery({ queryKey: keys.itemsWithoutCompany, queryFn: () => source.items.listWithoutCompany() });
}

export function useUnpaidStock() {
  const source = useDataSource();
  return useQuery({ queryKey: keys.unpaidStock, queryFn: () => source.items.listUnpaid() });
}

export function useSuppliers() {
  const source = useDataSource();
  return useQuery({ queryKey: keys.suppliers, queryFn: () => source.suppliers.list() });
}

export function useItemAssignments(itemIds: string[], enabled = true) {
  const source = useDataSource();
  return useQuery({ queryKey: keys.itemAssignments(itemIds), queryFn: () => source.assignments.listForItems(itemIds), enabled });
}

export function useDocumentItems(formId: string) {
  const source = useDataSource();
  return useQuery({ queryKey: keys.documentItems(formId), queryFn: () => source.custody.itemsOf(formId) });
}

export function useItem(itemId: string, enabled: boolean) {
  const source = useDataSource();
  return useQuery({ queryKey: keys.item(itemId), queryFn: () => source.items.get(itemId), enabled });
}

export function useIncomingItems(companyId: string) {
  const source = useDataSource();
  return useQuery({ queryKey: keys.incomingItems(companyId), queryFn: () => source.items.listIncoming(companyId) });
}

export function useMaintenance(companyId: string) {
  const source = useDataSource();
  return useQuery({ queryKey: keys.maintenance(companyId), queryFn: () => source.maintenance.list(companyId) });
}

export function useAssignments(companyId: string) {
  const source = useDataSource();
  return useQuery({ queryKey: keys.assignments(companyId), queryFn: () => source.assignments.list(companyId) });
}

export function useCustodyForms(companyId: string) {
  const source = useDataSource();
  return useQuery({ queryKey: keys.custody(companyId), queryFn: () => source.custody.list(companyId) });
}

export function useCustodyItems(companyId: string) {
  const source = useDataSource();
  return useQuery({ queryKey: keys.custodyItems(companyId), queryFn: () => source.custody.listItems(companyId) });
}

export function useEmployeeDocuments(companyId: string, employeeId: string) {
  const source = useDataSource();
  return useQuery({ queryKey: keys.employeeDocuments(companyId, employeeId), queryFn: () => source.custody.listForEmployee(employeeId) });
}

export function useEmployee(employeeId: string | null) {
  const source = useDataSource();
  return useQuery({ queryKey: keys.employee(employeeId ?? ''), queryFn: () => source.employees.get(employeeId ?? ''), enabled: Boolean(employeeId) });
}

export function useInactiveFromHr() {
  const source = useDataSource();
  return useQuery({ queryKey: keys.inactiveFromHr, queryFn: () => source.employees.listInactiveFromHr() });
}

export function useItemMaintenance(itemId: string) {
  const source = useDataSource();
  return useQuery({ queryKey: keys.itemMaintenance(itemId), queryFn: () => source.maintenance.listForItem(itemId), enabled: Boolean(itemId) });
}

export function useEmployeeAssignments(employeeId: string, enabled = true) {
  const source = useDataSource();
  return useQuery({ queryKey: keys.employeeAssignments(employeeId), queryFn: () => source.assignments.listForEmployee(employeeId), enabled: enabled && Boolean(employeeId) });
}

export function useItemsByIds(ids: string[], enabled = true) {
  const source = useDataSource();
  return useQuery({ queryKey: keys.itemsByIds(ids), queryFn: () => source.items.listByIds(ids), enabled: enabled && ids.length > 0 });
}

export function useOldNumbers(enabled: boolean) {
  const source = useDataSource();
  return useQuery({ queryKey: keys.oldNumbers, queryFn: () => source.custody.oldNumbers(), enabled });
}

export function useItNotes(enabled: boolean) {
  const source = useDataSource();
  return useQuery({ queryKey: keys.itNotes, queryFn: () => source.itNotes.list(), enabled });
}

export function useCompanyDocuments(enabled: boolean) {
  const source = useDataSource();
  return useQuery({ queryKey: keys.companyDocuments, queryFn: () => source.companyDocuments.list(), enabled });
}

export function useItDocuments(enabled: boolean) {
  const source = useDataSource();
  return useQuery({ queryKey: keys.itDocuments, queryFn: () => source.itDocuments.list(), enabled });
}

export function useMaintenanceCompanies(enabled = true) {
  const source = useDataSource();
  return useQuery({ queryKey: keys.maintenanceCompanies, queryFn: () => source.maintenanceCompanies.list(), enabled });
}

export function useMaintenanceInvoiced(enabled: boolean) {
  const source = useDataSource();
  return useQuery({ queryKey: keys.maintenanceInvoiced, queryFn: () => source.maintenance.listInvoiced(), enabled });
}

export function useCustodyForm(formId: string, enabled: boolean) {
  const source = useDataSource();
  return useQuery({ queryKey: keys.custodyForm(formId), queryFn: () => source.custody.get(formId), enabled });
}

export function useInvalidateCompany() {
  const queryClient = useQueryClient();
  return useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['company'] }),
      queryClient.invalidateQueries({ queryKey: keys.activity }),
      queryClient.invalidateQueries({ queryKey: ['employee'] }),
      queryClient.invalidateQueries({ queryKey: keys.itemsWithoutCompany }),
      queryClient.invalidateQueries({ queryKey: keys.unpaidStock }),
      queryClient.invalidateQueries({ queryKey: ['item'] }),
      queryClient.invalidateQueries({ queryKey: ['custody-form'] }),
      queryClient.invalidateQueries({ queryKey: keys.trash }),
      queryClient.invalidateQueries({ queryKey: keys.suppliers }),
      queryClient.invalidateQueries({ queryKey: keys.inactiveFromHr }),
    ]);
  }, [queryClient]);
}

export function useCompanyLists(companyId: string) {
  const employees = useEmployees(companyId);
  const items = useItems(companyId);
  const assignments = useAssignments(companyId);
  const custody = useCustodyForms(companyId);
  const custodyItems = useCustodyItems(companyId);
  const incoming = useIncomingItems(companyId);
  const queries = [employees, items, assignments, custody, custodyItems, incoming];
  const failed = queries.find((q) => q.error);
  const active = useMemo(() => (employees.data ?? []).filter((e) => e.status === 'active'), [employees.data]);
  const inactive = useMemo(() => (employees.data ?? []).filter((e) => e.status !== 'active'), [employees.data]);
  const incomingItems = useMemo(() => incoming.data ?? [], [incoming.data]);
  const held = useMemo(() => (
    { items: items.data ?? [], assignments: assignments.data ?? [], custody: custody.data ?? [], custodyItems: custodyItems.data ?? [] }
  ), [items.data, assignments.data, custody.data, custodyItems.data]);
  return {
    employees: active,
    inactive,
    ...held,
    incoming: incomingItems,
    isPending: queries.some((q) => q.isPending),
    error: failed?.error ? (failed.error as Error).message : null,
    refetch: () => { queries.forEach((q) => { void q.refetch(); }); },
  };
}

type CompanyLists = ReturnType<typeof useCompanyLists>;

const unique = <T,>(rows: T[], key: (row: T) => string): T[] => [...new Map(rows.map((row) => [key(row), row])).values()];

function useEveryCompanyLists(enabled: boolean): CompanyLists {
  const source = useDataSource();
  const { companies } = useScope();
  const combine = useCallback((results: Array<{ data?: unknown; isPending: boolean; error: unknown; refetch: () => unknown }>): CompanyLists => {
    const part = <T,>(company: number, n: number) => (results[company * 6 + n]?.data ?? []) as T[];
    const seen = companies.map((_, i) => ({
      items: part<Item>(i, 1), assignments: part<Assignment>(i, 2), custody: part<CustodyForm>(i, 3), custodyItems: part<CustodyItem>(i, 4),
    }));
    const employees = companies.flatMap((_, i) => part<Employee>(i, 0));
    const items = seen.flatMap((s) => s.items);
    const owned = new Set(items.map((it) => it.id));
    const failed = results.find((r) => r.error);
    return {
      employees: employees.filter((e) => e.status === 'active'),
      inactive: employees.filter((e) => e.status !== 'active'),
      items,
      assignments: unique(seen.flatMap((s) => s.assignments), (a) => a.id),
      custody: unique(seen.flatMap((s) => s.custody), (f) => f.id),
      custodyItems: unique(seen.flatMap((s) => s.custodyItems), (l) => `${l.custodyFormId}:${l.itemId}`),
      incoming: unique(companies.flatMap((_, i) => part<Item>(i, 5)).filter((it) => !owned.has(it.id)), (it) => it.id),
      isPending: results.some((r) => r.isPending),
      error: failed?.error ? (failed.error as Error).message : null,
      refetch: () => { results.forEach((r) => { void r.refetch(); }); },
    };
  }, [companies]);
  return useQueries({
    queries: companies.flatMap((c) => [
      { queryKey: keys.employees(c.id), queryFn: () => source.employees.list(c.id), enabled },
      { queryKey: keys.items(c.id), queryFn: () => source.items.list(c.id), enabled },
      { queryKey: keys.assignments(c.id), queryFn: () => source.assignments.list(c.id), enabled },
      { queryKey: keys.custody(c.id), queryFn: () => source.custody.list(c.id), enabled },
      { queryKey: keys.custodyItems(c.id), queryFn: () => source.custody.listItems(c.id), enabled },
      { queryKey: keys.incomingItems(c.id), queryFn: () => source.items.listIncoming(c.id), enabled },
    ]),
    combine,
  });
}

export function useScopeLists(): CompanyLists {
  const { all, company } = useScope();
  const one = useCompanyLists(company.id);
  const every = useEveryCompanyLists(all);
  return all ? every : one;
}

export function useScopeMaintenance(): { data: MaintenanceCase[] | undefined; isPending: boolean; error: Error | null; refetch: () => void } {
  const source = useDataSource();
  const { all, company, companies } = useScope();
  const combine = useCallback((results: Array<{ data?: MaintenanceCase[]; isPending: boolean; error: Error | null; refetch: () => unknown }>) => ({
    data: results.some((r) => r.isPending) ? undefined : results.flatMap((r) => r.data ?? []),
    isPending: results.some((r) => r.isPending),
    error: results.find((r) => r.error)?.error ?? null,
    refetch: () => { results.forEach((r) => { void r.refetch(); }); },
  }), []);
  return useQueries({
    queries: (all ? companies : [company]).map((c) => ({ queryKey: keys.maintenance(c.id), queryFn: () => source.maintenance.list(c.id) })),
    combine,
  });
}

export function useEmployeesOfEveryCompany(): { employees: Employee[]; isPending: boolean; error: string | null; refetch: () => void } {
  const source = useDataSource();
  const { companies } = useScope();
  const combine = useCallback((results: Array<{ data?: Employee[]; isPending: boolean; error: Error | null; refetch: () => unknown }>) => ({
    employees: results.flatMap((r) => r.data ?? []),
    isPending: results.some((r) => r.isPending),
    error: results.find((r) => r.error)?.error?.message ?? null,
    refetch: () => { results.forEach((r) => { void r.refetch(); }); },
  }), []);
  return useQueries({ queries: companies.map((c) => ({ queryKey: keys.employees(c.id), queryFn: () => source.employees.list(c.id) })), combine });
}
