import { StudyError } from '@study/server/api';
import type { ChatMessage, MessageVersion } from '@study/server/api';
import { skipToken, useMutation, useQuery } from '@tanstack/react-query';

import { useAiReadiness } from '#client/lib/ai-readiness.ts';
import { orpc } from '#client/lib/api/index.ts';

/** Retries retained conversion inputs or explicitly removes the failed empty version. */
export function useFailedConversion(message: ChatMessage, version: MessageVersion) {
  const readiness = useAiReadiness('tiny');
  const snapshot = useQuery(
    orpc.notes.replySnapshot.queryOptions({
      input: version.generationRequestId ? { requestId: version.generationRequestId } : skipToken
    })
  );
  const execution = useQuery(
    orpc.workflows.executions.queryOptions({
      input: version.generationRequestId
        ? { correlationId: version.generationRequestId, limit: 30 }
        : skipToken
    })
  );
  const conversion = snapshot.data?.generation?.conversion;
  const mutation = useMutation({
    mutationFn: async (action: 'retry' | 'discard') => {
      if (action === 'discard') {
        await orpc.notes.deleteMessageVersion.call({
          messageId: message.id,
          versionId: version.id
        });

        return;
      }

      if (readiness !== 'ready') return;

      if (!conversion) throw new StudyError('invalid_input', 'Conversion input is unavailable');

      await orpc.notes.convertMessage.call({
        messageId: message.id,
        expectedActiveVersionId: conversion.baseVersionId,
        strategyId: conversion.strategyId
      });
    }
  });

  return {
    snapshot,
    mutation,
    readiness,
    failureKind: execution.data?.items.find((item) => item.outcome === 'failure')?.failureKind,
    canRetry:
      readiness === 'ready' &&
      !!conversion &&
      !message.versions.some(
        (version) => version.status === 'pending' || version.status === 'writing'
      )
  };
}
