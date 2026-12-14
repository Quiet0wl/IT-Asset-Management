import { useMemo } from 'react';
import { Link } from 'react-router';
import { useScope } from '@/app/providers/CompanyProvider';
import { useEmployeesOfEveryCompany } from '@/data/hooks';
import type { Company, Employee } from '@/data/types';
import { EmptyState, ErrorBlock, Loading, Panel } from '@/ui/blocks';
import { BilingualText } from '@/ui/BilingualText';
import { plural } from '@/lib/format';
import { t } from '@/i18n/translate';
import { useIsPhone } from '@/lib/useIsPhone';
import { buildOrgTree, type OrgTree } from './org-tree';
import { OrgChart } from './OrgChart';
import { OrgDrill } from './OrgDrill';
import { shownPosition } from './position';
import styles from './DepartmentsTree.module.css';

export function DepartmentsTree() {
  const { all, company, companies } = useScope();
  const everyone = useEmployeesOfEveryCompany();
  const active = useMemo(() => everyone.employees.filter((e) => e.status === 'active'), [everyone.employees]);
  const trees = useMemo(() => (all ? companies : [company]).map((c) => ({ company: c, tree: buildOrgTree(active.filter((e) => e.companyId === c.id), everyone.employees) })), [all, companies, company, active, everyone.employees]);

  if (everyone.isPending) return <Loading />;
  if (everyone.error) return <ErrorBlock message={everyone.error} onRetry={everyone.refetch} />;
  return (
    <div className={styles.page}>
      {trees.map(({ company: c, tree }) => <CompanyTree key={c.id} company={c} tree={tree} heading={all} />)}
    </div>
  );
}

function CompanyTree({ company, tree, heading }: { company: Company; tree: OrgTree; heading: boolean }) {
  const phone = useIsPhone();
  return (
    <section className={styles.company} aria-label={t('{company} organisation', { company: company.name })}>
      {heading ? <h2 className={styles.companyName}><span className={styles.swatch} style={{ background: company.color }} />{company.name}</h2> : null}
      {!tree.roots.length && !tree.unplaced.length ? <Panel><EmptyState title={t('No active employees')} /></Panel> : <>
        <Panel
          title={t('Organisation ({people})', { people: plural(tree.placed, 'person', 'people') })}
          actions={tree.roots.length ? <span className={styles.hint}>{phone ? t('Tap a person to go one level down') : t('Click a box to open the level under it')}</span> : null}
        >
          {!tree.roots.length
            ? <EmptyState title={t('Nobody has a manager')}>{t('Dynamics gives no manager for anyone here yet.')}</EmptyState>
            : phone ? <OrgDrill roots={tree.roots} /> : <OrgChart roots={tree.roots} />}
        </Panel>
        {tree.unplaced.length ? (
          <Panel title={t('Not placed ({count})', { count: tree.unplaced.length })} className={styles.apart}>
            <p className={styles.apartNote}>{t('No manager in Dynamics and nobody under them: they stay out of the tree until it is known who they are.')}</p>
            <ul className={styles.unplaced}>{tree.unplaced.map((e) => <li key={e.id}><Person employee={e} /></li>)}</ul>
          </Panel>
        ) : null}
      </>}
    </section>
  );
}

function Person({ employee }: { employee: Employee }) {
  return (
    <span className={styles.person}>
      <Link to={`/employees/${employee.id}`} className={styles.name}>{employee.name}</Link>
      <span className={styles.position}>{shownPosition(employee) || t('No position')}</span>
      <span className={styles.department}>{employee.department ? <BilingualText text={employee.department} /> : t('No department')}</span>
    </span>
  );
}
