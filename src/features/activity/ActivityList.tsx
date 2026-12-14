import { useState } from 'react';
import { Link } from 'react-router';
import type { ActivityEntry } from '@/data/types';
import { useCompany } from '@/app/providers/CompanyProvider';
import { formatDateTime } from '@/lib/dates';
import { t, tn } from '@/i18n/translate';
import { Button } from '@/ui/Button';
import { ErrorBlock, Loading } from '@/ui/blocks';
import { describeEntry, entityPath, entryAsSeen, fieldLabel, isCompanyField, NAMELESS_DOCUMENT, valueLabel } from './describe';
import { EMPTY_FILTER, useActivity } from './useActivity';
import styles from './ActivityList.module.css';

function Entry({ entry: logged, showCompany }: { entry: ActivityEntry; showCompany: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const { companies } = useCompany();
  const entry = entryAsSeen(logged);
  const path = entityPath(entry);
  const sentence = describeEntry(entry);
  const changes = entry.changes ? Object.entries(entry.changes) : [];
  const shown = expanded ? changes : changes.slice(0, 3);
  const value = (key: string, v: unknown) => (isCompanyField(key) ? companies.find((c) => c.id === v)?.name : undefined) ?? valueLabel(key, v);
  const company = showCompany ? companies.find((c) => c.id === entry.companyId)?.name : null;

  return (
    <li className={styles.entry}>
      <time className={styles.when} dateTime={entry.occurredAt}>{formatDateTime(entry.occurredAt)}</time>
      <div className={styles.text}>
        {entry.source === 'system'
          ? <><span className={styles.auto}>{t('Automatically')}</span>{entry.actorLabel ? t(' (started by {actor})', { actor: entry.actorLabel }) : ''} </>
          : <><span className={styles.who}>{entry.actorLabel || t('Someone')}</span> </>}
        {path && entry.entityLabel ? sentenceWithLink(sentence, [entry.entityLabel, t(NAMELESS_DOCUMENT)], path) : sentence}
      </div>
      {company ? <div className={styles.company}>{company}</div> : null}
      {shown.length ? (
        <div className={styles.changes}>
          {shown.map(([key, change]) => (
            <span key={key} className={styles.change}><b>{fieldLabel(key)}</b><s>{value(key, change.from)}</s><span>{value(key, change.to)}</span></span>
          ))}
        </div>
      ) : null}
      {changes.length > 3 && !expanded ? <button type="button" className={styles.more} onClick={() => setExpanded(true)}>{t('Show all {n} changes', { n: changes.length })}</button> : null}
      {entry.action === 'imported' || entry.action === 'synced' ? (
        <>
          <button type="button" className={styles.more} onClick={() => setExpanded((open) => !open)} aria-expanded={expanded}>{expanded ? t('Hide the details') : t('Show the details')}</button>
          {expanded ? <ImportDetails batchId={entry.id} /> : null}
        </>
      ) : null}
    </li>
  );
}

function ImportDetails({ batchId }: { batchId: number }) {
  const query = useActivity({ ...EMPTY_FILTER, batchId }, 50);
  const entries = query.data?.pages.flatMap((p) => p.entries) ?? [];
  if (query.isPending) return <div className={styles.nested}><Loading /></div>;
  if (query.error) return <div className={styles.nested}><ErrorBlock message={(query.error as Error).message} onRetry={() => void query.refetch()} /></div>;
  return (
    <div className={styles.nested}>
      <div className={styles.nestedHead}>{query.hasNextPage ? t('The first {count}', { count: tn(entries.length, 'line') }) : tn(entries.length, 'line')}</div>
      <ActivityList entries={entries} />
      {query.hasNextPage ? <div className={styles.nestedMore}><Button size="sm" onClick={() => void query.fetchNextPage()} loading={query.isFetchingNextPage}>{t('Show more')}</Button></div> : null}
    </div>
  );
}

function sentenceWithLink(sentence: string, labels: string[], path: string) {
  const label = labels.find((l) => l && l !== 'N/A' && sentence.includes(l));
  if (!label) return sentence;
  const i = sentence.indexOf(label);
  return <>{sentence.slice(0, i)}<Link to={path}>{label}</Link>{sentence.slice(i + label.length)}</>;
}

export function ActivityList({ entries, showCompany = false }: { entries: ActivityEntry[]; showCompany?: boolean }) {
  return <ol className={styles.list}>{entries.map((e) => <Entry key={e.id} entry={e} showCompany={showCompany} />)}</ol>;
}
