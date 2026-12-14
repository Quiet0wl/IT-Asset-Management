import { useState } from 'react';
import { t } from '@/i18n/translate';
import { Button } from './Button';
import styles from './Table.module.css';

export interface Paging<T> {
  rows: T[];
  page: number;
  pages: number;
  from: number;
  to: number;
  total: number;
  setPage: (page: number) => void;
}

export function usePaging<T>(rows: T[], size = 50, resetKey = ''): Paging<T> {
  const [wanted, setWanted] = useState({ key: resetKey, page: 0 });
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const page = Math.min(wanted.key === resetKey ? wanted.page : 0, pages - 1);
  const setPage = (next: number) => setWanted({ key: resetKey, page: next });
  const from = rows.length ? page * size + 1 : 0;
  const to = Math.min(rows.length, (page + 1) * size);
  return { rows: rows.slice(page * size, (page + 1) * size), page, pages, from, to, total: rows.length, setPage };
}

export function Pager<T>({ paging, noun }: { paging: Paging<T>; noun: string }) {
  return (
    <span className={styles.pager}>
      <span>{paging.total ? t('{from} to {to} of {total} {noun}', { from: paging.from, to: paging.to, total: paging.total, noun }) : t('No {noun}', { noun })}</span>
      {paging.pages > 1 ? <>
        <Button size="sm" onClick={() => paging.setPage(paging.page - 1)} disabled={paging.page === 0}>{t('Previous')}</Button>
        <span>{t('Page {page} of {pages}', { page: paging.page + 1, pages: paging.pages })}</span>
        <Button size="sm" onClick={() => paging.setPage(paging.page + 1)} disabled={paging.page >= paging.pages - 1}>{t('Next')}</Button>
      </> : null}
    </span>
  );
}
