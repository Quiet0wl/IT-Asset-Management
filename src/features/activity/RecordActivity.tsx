import { Link } from 'react-router';
import type { ActivityFilter } from '@/data/types';
import { ACTIVITY_SHOWN } from '@/app/features';
import { Panel, PanelBody, ErrorBlock, Loading, EmptyState } from '@/ui/blocks';
import { Button } from '@/ui/Button';
import { ActivityList } from './ActivityList';
import { EMPTY_FILTER, useActivity } from './useActivity';
import { t } from '@/i18n/translate';

interface RecordActivityProps { filter: Partial<ActivityFilter>; title?: string }

export function RecordActivity(props: RecordActivityProps) {
  return ACTIVITY_SHOWN ? <RecordActivityPanel {...props} /> : null;
}

function RecordActivityPanel({ filter, title = t('Activity') }: RecordActivityProps) {
  const full = { ...EMPTY_FILTER, ...filter };
  const query = useActivity(full, 20);
  const entries = query.data?.pages.flatMap((p) => p.entries) ?? [];
  const params = new URLSearchParams();
  if (full.employeeId) params.set('employee', full.employeeId);
  if (full.entityId) params.set('entity', full.entityId);

  return (
    <Panel title={title} actions={<Link to={`/activity?${params}`}>{t('Open in Activity')}</Link>}>
      <PanelBody>
        {query.isPending ? <Loading /> : query.error ? <ErrorBlock message={(query.error as Error).message} onRetry={() => void query.refetch()} />
          : !entries.length ? <EmptyState title={t('No activity yet')} />
            : <>
              <ActivityList entries={entries} />
              {query.hasNextPage ? <div style={{ marginTop: 12 }}><Button size="sm" onClick={() => void query.fetchNextPage()} loading={query.isFetchingNextPage}>{t('Show more')}</Button></div> : null}
            </>}
      </PanelBody>
    </Panel>
  );
}
