import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { num, t } from '@/i18n/translate';
import { ChevronIcon, FitIcon, ZoomInIcon, ZoomOutIcon } from '@/ui/icons';
import { IconButton } from '@/ui/IconButton';
import { plural } from '@/lib/format';
import type { OrgNode } from './org-tree';
import { OrgName, OutsideNote, orgDepartment, orgPosition } from './org-labels';
import { usePan } from './usePan';
import styles from './OrgChart.module.css';

const MIN_ZOOM = 0.3;
const MAX_ZOOM = 1.6;
const STEP = 1.25;
const PAD = 24;

const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

interface Anchor { x: number; y: number; screenX: number; screenY: number }

export function OrgChart({ roots }: { roots: OrgNode[] }) {
  const area = usePan<HTMLDivElement>();
  const chart = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  const [zoom, setZoom] = useState(1);
  const anchor = useRef<Anchor | null>(null);
  const reveal = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    const el = area.current;
    if (!el || !chart.current) return;
    const a = anchor.current;
    if (a) {
      anchor.current = null;
      const c = chart.current.getBoundingClientRect();
      el.scrollLeft += c.left + a.x * zoom - a.screenX;
      el.scrollTop += c.top + a.y * zoom - a.screenY;
    }
    const box = reveal.current;
    reveal.current = null;
    const team = box?.nextElementSibling;
    if (!box || !team) return;
    const view = el.getBoundingClientRect();
    const over = team.getBoundingClientRect().bottom - (view.bottom - PAD);
    if (over > 0) el.scrollTop += Math.min(over, box.getBoundingClientRect().top - (view.top + PAD));
  }, [open, zoom, area]);

  const zoomTo = useCallback((next: number, screenX?: number, screenY?: number) => {
    const el = area.current;
    if (!el || !chart.current) return;
    const view = el.getBoundingClientRect();
    const sx = screenX ?? (view.left + view.right) / 2;
    const sy = screenY ?? (view.top + view.bottom) / 2;
    const c = chart.current.getBoundingClientRect();
    anchor.current = { x: (sx - c.left) / zoom, y: (sy - c.top) / zoom, screenX: sx, screenY: sy };
    setZoom(clampZoom(next));
  }, [area, zoom]);

  const fit = () => {
    const el = area.current;
    if (!el || !chart.current) return;
    const c = chart.current.getBoundingClientRect();
    setZoom(clampZoom(Math.min(1, (el.clientWidth - 2 * PAD) / (c.width / zoom), (el.clientHeight - 2 * PAD) / (c.height / zoom))));
    el.scrollTo({ left: 0, top: 0 });
  };

  useEffect(() => {
    const el = area.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      zoomTo(zoom * Math.exp(-e.deltaY * 0.0025), e.clientX, e.clientY);
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [area, zoom, zoomTo]);

  const toggle = (key: string, box: HTMLElement | null) => {
    const opening = !open.has(key);
    if (opening) reveal.current = box;
    setOpen((was) => {
      const next = new Set(was);
      if (opening) next.add(key); else next.delete(key);
      return next;
    });
  };

  const lanes = Math.max(...roots.map((r) => r.children.length));
  return (
    <div className={styles.frame}>
      <div className={styles.tools}>
        <IconButton label={t('Zoom out')} onClick={() => zoomTo(zoom / STEP)} disabled={zoom <= MIN_ZOOM}><ZoomOutIcon size={17} /></IconButton>
        <IconButton label={t('Zoom in')} onClick={() => zoomTo(zoom * STEP)} disabled={zoom >= MAX_ZOOM}><ZoomInIcon size={17} /></IconButton>
        <IconButton label={t('Fit to screen')} onClick={fit}><FitIcon size={17} /></IconButton>
      </div>
      <div ref={area} className={styles.area} data-org-area>
        <div className={styles.stage}>
          <div ref={chart} className={styles.chart} style={{ zoom, '--lanes': lanes } as CSSProperties}>
            {roots.map((root) => (
              <section key={root.key} className={styles.block}>
                <PersonBox node={root} kind="top" />
                <span className={styles.stem} aria-hidden />
                <ul className={styles.lanes} style={{ '--lanes': root.children.length } as CSSProperties}>
                  {root.children.map((lane) => (
                    <li key={lane.key} className={styles.lane}>
                      <span className={styles.laneName}>{orgDepartment(lane)}</span>
                      <Person node={lane} kind="head" open={open} onToggle={toggle} />
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

type Kind = 'top' | 'head' | 'member';
type Toggle = (key: string, box: HTMLElement | null) => void;

function Person({ node, kind, open, onToggle }: { node: OrgNode; kind: Kind; open: ReadonlySet<string>; onToggle: Toggle }) {
  const isOpen = open.has(node.key);
  return (
    <>
      <PersonBox node={node} kind={kind} open={isOpen} onToggle={onToggle} />
      {isOpen ? (
        <ul className={styles.team}>
          {node.children.map((child) => <li key={child.key}><Person node={child} kind="member" open={open} onToggle={onToggle} /></li>)}
        </ul>
      ) : null}
    </>
  );
}

function PersonBox({ node, kind, open = false, onToggle }: { node: OrgNode; kind: Kind; open?: boolean; onToggle?: Toggle }) {
  const box = useRef<HTMLDivElement>(null);
  const under = onToggle && node.children.length > 0;
  return (
    <div ref={box} className={[styles.box, styles[kind], open ? styles.open : ''].join(' ')} title={[node.name, orgPosition(node), orgDepartment(node)].join('\n')}>
      {under ? <button type="button" className={styles.toggle} onClick={() => onToggle(node.key, box.current)} aria-expanded={open} aria-label={open ? t('Close the people under {name}', { name: node.name }) : t('Open the people under {name}', { name: node.name })} /> : null}
      <span className={styles.text}>
        <OrgName node={node} className={styles.name} />
        <span className={styles.position}>{orgPosition(node)}</span>
        {node.outside ? <span className={styles.outside}><OutsideNote node={node} /></span> : null}
      </span>
      {under ? <span className={styles.count} title={t('{people} under', { people: plural(node.size, 'person', 'people') })}><ChevronIcon size={12} />{num(node.size)}</span> : null}
    </div>
  );
}
