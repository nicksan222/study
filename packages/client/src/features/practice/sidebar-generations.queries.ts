import type { ErrorKind } from '@study/server/api';
import { skipToken, useMutation, useQuery } from '@tanstack/react-query';

import { needsAiSettings } from '#client/lib/ai-failure.tsx';
import { useAiReadiness } from '#client/lib/ai-readiness.ts';
import { orpc, toStudyError } from '#client/lib/api/index.ts';
import { localFamily, useLocalCell } from '#client/lib/local-state.ts';
import { useSetupCompleted } from '#client/lib/use-setup-completed.ts';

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

/** The kinds that say nothing about whether the server took the request. */
const uncertain: readonly ErrorKind[] = ['transient', 'internal', 'cancelled'];

/** Separates a retry that may still have been taken from one the server definitely declined. */
function retryRejection(error: Error | null) {
  const kind = error && toStudyError(error).kind;
  const unconfirmed = kind !== null && uncertain.includes(kind);

  return {
    isError: unconfirmed,
    /** Why the server definitely declined the retry. */
    refusal: unconfirmed ? null : kind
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
  const rejection = retryRejection(admitted ? null : operation.error);
  const reconnected = useSetupCompleted(
    useAiReadiness('medium'),
    needsAiSettings(rejection.refusal)
  );

  return {
    isPending: operation.isPending || waiting,
    isError: rejection.isError,
    /** Completing the AI setup settles a refusal that asked for it. */
    refusal: reconnected ? null : rejection.refusal,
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
