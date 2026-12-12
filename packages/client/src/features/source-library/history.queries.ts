import type { SourceId, ContentSnapshotId } from '@study/server/api';
import { skipToken, useQuery } from '@tanstack/react-query';

import { orpc } from '#client/lib/api/index.ts';
import { useCursorRecovery, useCursorWindow } from '#client/lib/cursor-window.tsx';

/** A bounded prefix stays one authoritative snapshot when revision ordering changes. */
export function useSourceHistory(sourceId: SourceId, open: boolean) {
  const window = useCursorWindow<{ revision: bigint; snapshotId: ContentSnapshotId }>(
    String(sourceId)
  );
  const limit = window.limit;
  const history = useQuery(
    orpc.sources.extractions.queryOptions({
      input: open ? { sourceId, limit, before: window.cursor } : skipToken
    })
  );

  useCursorRecovery(window, history.error);

  return {
    ...history,
    limit,
    hasPrevious: window.hasPrevious,
    previous: window.previous,
    loadMore: () => window.more(history.data?.next)
  };
}
