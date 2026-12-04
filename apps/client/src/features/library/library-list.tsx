import type { MaterialId, ProjectId } from '@study/contracts';
import { LoadMoreButton, Button } from '@study/ui';
import { skipToken, useQuery } from '@tanstack/react-query';
import { useParams, useSearch } from '@tanstack/react-router';
import { useCallback, useState } from 'react';

import { orpc } from '#client/lib/api/index.ts';
import { useCursorRecovery } from '#client/lib/cursor-window.tsx';
import { useI18n } from '#client/lib/i18n.tsx';
import type { Materials, Subjects } from '#client/lib/study-client/types.ts';

import { LibraryListView } from './library-list.view';
import { libraryItems } from './library.logic';

export function LibraryList({
  subjects,
  project,
  blocked,
  ready,
  query
}: {
  subjects: Subjects;
  project?: ProjectId;
  blocked: boolean;
  ready: boolean;
  query: string;
}) {
  const { t } = useI18n();
  const params = useParams({ strict: false });
  const search = useSearch({ from: '__root__' });
  const scope = String(project ?? 'global');
  const [pagination, setPagination] = useState<{ scope: string; cursors: MaterialId[] }>({
    scope,
    cursors: []
  });
  const cursors = pagination.scope === scope ? pagination.cursors : [];
  const enabled = !blocked && ready;
  const result = useQuery(
    orpc.materials.list.queryOptions({
      input: enabled
        ? { projectId: project, archived: false, limit: 100, cursor: cursors.at(-1) }
        : skipToken
    })
  );
  const progress = useMaterialProgress(result.data?.items, enabled);
  const reset = useCallback(() => setPagination({ scope, cursors: [] }), [scope]);

  useCursorRecovery({ cursor: cursors.at(-1), reset }, result.error);
  const state = listState(result, project);

  return (
    <>
      {cursors.length > 0 && (
        <Button
          variant="ghost-muted"
          onClick={() => setPagination({ scope, cursors: cursors.slice(0, -1) })}
        >
          {t('Back')}
        </Button>
      )}
      {result.data?.nextCursor && (
        <LoadMoreButton
          variant="ghost-muted"
          label={t('LibraryMore')}
          onClick={() => {
            if (result.data?.nextCursor)
              setPagination({ scope, cursors: [...cursors, result.data.nextCursor] });
          }}
        />
      )}

      <LibraryListView
        {...{ state, subjects, blocked, query, search }}
        selectedMaterial={params.materialId}
        progress={progress.data}
        reload={() => {
          void result.refetch();
        }}
      />
    </>
  );
}

function useMaterialProgress(items: readonly { id: MaterialId }[] | undefined, enabled: boolean) {
  return useQuery(
    orpc.learning.materialProgress.queryOptions({
      input:
        enabled && items?.length
          ? { materialIds: items.map((material) => material.id) }
          : skipToken
    })
  );
}

function listState<E>(
  result: { isError: boolean; error: E; data?: { items: Materials } },
  project?: ProjectId
) {
  if (result.isError) return { status: 'error' as const, error: result.error };

  if (!result.data) return { status: 'pending' as const };

  return { status: 'success' as const, data: libraryItems(result.data.items, project) };
}
