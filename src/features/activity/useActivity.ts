import { useInfiniteQuery } from '@tanstack/react-query';
import { useDataSource } from '@/data/DataSourceContext';
import { keys } from '@/data/keys';
import type { ActivityFilter } from '@/data/types';

export const EMPTY_FILTER: ActivityFilter = {
  companyId: null, search: '', source: '', action: '', entityType: '', entityId: '', employeeId: '', actorId: '', from: '', to: '',
};

export function useActivity(filter: ActivityFilter, pageSize = 50, enabled = true) {
  const source = useDataSource();
  return useInfiniteQuery({
    queryKey: [...keys.activity, filter, pageSize],
    queryFn: ({ pageParam }) => source.activity.list(filter, { limit: pageSize, before: pageParam || undefined }),
    initialPageParam: '',
    enabled,
    getNextPageParam: (last) => (last.hasMore ? last.entries[last.entries.length - 1]?.occurredAt ?? undefined : undefined),
  });
}
