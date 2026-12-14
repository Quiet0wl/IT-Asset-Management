import { Fragment, useState } from 'react';
import { plural } from '@/lib/format';
import { num, t } from '@/i18n/translate';
import { tx } from '@/i18n/tx';
import type { OrgNode } from './org-tree';
import { OrgName, OutsideNote, orgDepartment, orgPosition } from './org-labels';
import styles from './OrgDrill.module.css';

export function OrgDrill({ roots }: { roots: OrgNode[] }) {
  const [path, setPath] = useState<string[]>([]);
  const trail: OrgNode[] = [];
  let level = roots;
  for (const key of path) {
    const next = level.find((n) => n.key === key);
    if (!next) break;
    trail.push(next);
    level = next.children;
  }
  const current = trail[trail.length - 1] ?? null;
  const manager = trail[trail.length - 2] ?? null;
  const goTo = (depth: number) => setPath(path.slice(0, depth));

  return (
    <div className={styles.drill}>
      <nav className={styles.path} aria-label={t('Where you are in the organisation')}>
        <button type="button" onClick={() => goTo(0)} aria-current={current ? undefined : 'location'}>{t('Top')}</button>
        {trail.map((n, i) => (
          <Fragment key={n.key}>
            <span className={styles.sep} aria-hidden>›</span>
            <button type="button" onClick={() => goTo(i + 1)} aria-current={n === current ? 'location' : undefined}>{n.name}</button>
          </Fragment>
        ))}
      </nav>

      {current ? (
        <div className={styles.focus}>
          {manager ? (
            <>
              <button type="button" className={styles.manager} onClick={() => goTo(trail.length - 1)}>
                {tx('Reports to {name}', { name: <strong>{manager.name}</strong> })}{manager.position || manager.employee?.positionAr ? <> · {orgPosition(manager)}</> : null}
              </button>
              <span className={styles.wire} aria-hidden />
            </>
          ) : null}
          <div className={styles.current}>
            <OrgName node={current} className={styles.currentName} />
            <span className={styles.position}>{orgPosition(current)}</span>
            <span className={styles.department}>{orgDepartment(current)}</span>
            {current.outside ? <span className={styles.outside}><OutsideNote node={current} /></span> : null}
            <span className={styles.under}>
              {current.children.length ? t('{people} under, {direct} directly', { people: plural(current.size, 'person', 'people'), direct: current.children.length }) : t('Nobody under them')}
            </span>
          </div>
          {current.children.length ? <span className={styles.wire} aria-hidden /> : null}
        </div>
      ) : null}

      {level.length ? (
        <ul className={[styles.grid, current ? styles.team : ''].join(' ')}>
          {level.map((n) => (
            <li key={n.key}>
              <button type="button" className={styles.card} onClick={() => setPath([...trail.map((x) => x.key), n.key])}>
                <span className={styles.cardText}>
                  <span className={styles.cardName}>{n.name}</span>
                  <span className={styles.cardPosition}>{orgPosition(n)}</span>
                  <span className={styles.cardDepartment}>{orgDepartment(n)}</span>
                  {n.outside ? <span className={styles.cardOutside}><OutsideNote node={n} /></span> : null}
                </span>
                <span className={styles.count} title={n.size ? t('{people} under', { people: plural(n.size, 'person', 'people') }) : t('Nobody under them')}>{n.size ? `${num(n.size)} ›` : '—'}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
