import type { ReactNode } from 'react';
import type { Condition, CustodyStatus, EmployeeStatus, ItemStatus } from '@/data/types';
import { t } from '@/i18n/translate';
import { CONDITION_LABEL, CUSTODY_STATUS_LABEL, EMPLOYEE_STATUS_LABEL, ITEM_STATUS_HINT, ITEM_STATUS_LABEL } from '@/lib/format';
import styles from './Pill.module.css';

type Tone = 'neutral' | 'ok' | 'warn' | 'bad' | 'accent' | 'info' | 'muted';

export function Pill({ tone = 'neutral', title, children }: { tone?: Tone; title?: string; children: ReactNode }) {
  return <span className={[styles.pill, tone !== 'neutral' ? styles[tone] : ''].join(' ')} title={title}>{children}</span>;
}

const CONDITION_TONE: Record<Condition, Tone> = { new: 'accent', used: 'ok' };
export function ConditionPill({ condition }: { condition: Condition }) {
  return <Pill tone={CONDITION_TONE[condition]}>{t(CONDITION_LABEL[condition])}</Pill>;
}

const CUSTODY_TONE: Record<CustodyStatus, Tone> = { draft: 'muted', generated: 'warn', signed: 'ok', void: 'muted' };
export function CustodyStatusPill({ status }: { status: CustodyStatus }) {
  return <Pill tone={CUSTODY_TONE[status]}>{t(CUSTODY_STATUS_LABEL[status])}</Pill>;
}

const RATING_TONE: Record<string, Tone> = { excellent: 'ok', good: 'ok', fair: 'warn', basic: 'warn' };
export function RatingPill({ rating }: { rating: string }) {
  const value = rating.trim();
  return value ? <Pill tone={RATING_TONE[value.toLowerCase()] ?? 'neutral'}>{t(value)}</Pill> : null;
}

export function StatusDot({ tone, children }: { tone: 'ok' | 'accent' | 'bad' | 'warn' | 'muted'; children: ReactNode }) {
  const cls = { ok: styles.dotOk, accent: styles.dotAccent, bad: styles.dotBad, warn: styles.dotWarn, muted: styles.dotMuted }[tone];
  return <span className={[styles.dot, cls].join(' ')}>{children}</span>;
}

const ITEM_TONE: Record<ItemStatus, 'ok' | 'accent' | 'bad' | 'warn' | 'muted'> = {
  in_stock: 'accent', on_hold: 'warn', assigned: 'ok', pending_return: 'bad', maintenance: 'warn', damaged: 'bad', temporary: 'accent', retired: 'muted',
};
export function ItemStatusDot({ status }: { status: ItemStatus }) {
  return <span title={t(ITEM_STATUS_HINT[status])}><StatusDot tone={ITEM_TONE[status]}>{t(ITEM_STATUS_LABEL[status])}</StatusDot></span>;
}

export function ItemStatusPill({ status }: { status: ItemStatus }) {
  return <Pill tone={ITEM_TONE[status]} title={t(ITEM_STATUS_HINT[status])}>{t(ITEM_STATUS_LABEL[status])}</Pill>;
}

export function EmployeeStatusDot({ status }: { status: EmployeeStatus }) {
  return <StatusDot tone={status === 'active' ? 'ok' : 'muted'}>{t(EMPLOYEE_STATUS_LABEL[status])}</StatusDot>;
}
