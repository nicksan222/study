import type { MaterialId, ProjectId, QuizAttemptId } from '@study/server/api';
import { skipToken, useMutation, useQuery } from '@tanstack/react-query';

import { orpc } from '#client/lib/api/index.ts';
import { useCursorRecovery, useCursorWindow } from '#client/lib/cursor-window.tsx';

export function useAttempts(materialId: MaterialId, enabled: boolean) {
  const pagination = useCursorWindow<QuizAttemptId>(String(materialId));
  const query = useQuery(
    orpc.learning.attempts.queryOptions({
      input: enabled
        ? { materialId, limit: pagination.limit, cursor: pagination.cursor }
        : skipToken
    })
  );

  useCursorRecovery(pagination, query.error);

  return {
    ...query,
    pagination,
    hasNextPage: !!query.data?.nextCursor,
    isFetchingNextPage: query.isFetching,
    fetchNextPage: () => pagination.more(query.data?.nextCursor)
  };
}

export function useArchivedMaterials(projectId: ProjectId | undefined, enabled: boolean) {
  const pagination = useCursorWindow<MaterialId>(String(projectId ?? 'global'));
  const query = useQuery(
    orpc.materials.list.queryOptions({
      input: enabled
        ? { projectId, archived: true, limit: pagination.limit, cursor: pagination.cursor }
        : skipToken
    })
  );

  useCursorRecovery(pagination, query.error);

  return {
    ...query,
    pagination,
    hasNextPage: !!query.data?.nextCursor,
    isFetchingNextPage: query.isFetching,
    fetchNextPage: () => pagination.more(query.data?.nextCursor)
  };
}

export function useMaterialArchive(id: MaterialId, archived: boolean) {
  const archive = useMutation(orpc.materials.archive.mutationOptions());
  const restore = useMutation(orpc.materials.unarchive.mutationOptions());
  const mutation = archived ? restore : archive;

  return { ...mutation, mutateAsync: () => mutation.mutateAsync({ id }) };
}
