import { skipToken, useMutation, useQuery } from '@tanstack/react-query';

import { localFamily, useLocalCell } from '#client/features/note-workspace/local-state.ts';
import { orpc } from '#client/lib/api/index.ts';

const generationRetry = localFamily(
  (_requestId: string): { key: string; acknowledged: boolean } | null => null
);

/** Stop and retry share one request; retrying clears a stale stop failure. */
export function useGenerationControls(requestId: string) {
  const stop = useMutation(orpc.materials.cancelMaterialGeneration.mutationOptions());
  const retry = useGenerationRetry(requestId);

  return {
    stop,
    retry,
    stopGeneration: () => stop.mutate({ requestId }),
    retryGeneration: () => {
      stop.reset();
      retry.retry();
    }
  };
}

/** An uncertain transport receipt retains its intent across navigation and caller remounts. */
function useGenerationRetry(requestId: string) {
  const cell = generationRetry(requestId);
  const attempt = useLocalCell(cell);
  const operation = useMutation(orpc.materials.retryMaterialGeneration.mutationOptions());
  const execution = useQuery(
    orpc.workflows.executions.queryOptions({
      input: attempt ? { correlationId: requestId, eventId: attempt.key, limit: 30 } : skipToken
    })
  );
  const admitted = execution.data?.items[0];
  const failed = admitted?.outcome === 'failure';
  const waiting = !!attempt && !failed && (attempt.acknowledged || !!admitted);

  return {
    isPending: operation.isPending || waiting,
    isError: operation.isError && !admitted,
    retry() {
      if (operation.isPending || waiting) return;

      const key = attempt && !failed ? attempt.key : crypto.randomUUID();

      cell.set({ key, acknowledged: false });
      void operation.mutateAsync({ requestId, retryId: key }).then(
        () =>
          cell.update((current) =>
            current?.key === key ? { ...current, acknowledged: true } : current
          ),
        () => {}
      );
    }
  };
}
