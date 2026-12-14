import { Link } from 'react-router';
import { CompanyTag } from '@/layout/CompanyTag';
import { t } from '@/i18n/translate';
import { tx } from '@/i18n/tx';
import { localValue } from '@/i18n/values';
import type { OrgNode } from './org-tree';
import { shownPosition } from './position';

export function OrgName({ node, className }: { node: OrgNode; className: string | undefined }) {
  return node.employee ? <Link to={`/employees/${node.employee.id}`} className={className}>{node.name}</Link> : <span className={className}>{node.name}</span>;
}

export const orgPosition = (node: OrgNode): string => shownPosition({ position: node.position, positionAr: node.employee?.positionAr ?? '' }) || t('No position');
export const orgDepartment = (node: OrgNode): string => localValue(node.department) || t('No department');

export function OutsideNote({ node }: { node: OrgNode }) {
  const e = node.employee;
  if (!e) return <>{t('Not among the employees of the site')}</>;
  if (e.status !== 'active') return <>{t('Inactive')}</>;
  return <>{tx('Works in {company}', { company: <CompanyTag companyId={e.companyId} /> })}</>;
}
