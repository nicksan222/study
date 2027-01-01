import type { StaticMessageKey } from '@study/localization';
import type { ErrorKind, NoteId } from '@study/server/api';
import { toastManager } from '@study/ui';
import { skipToken, useMutation, useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';

import { aiSettingsHelp } from '#client/lib/ai-failure.tsx';
import { openAiSettings } from '#client/lib/ai-settings-dialog.ts';
import { orpc, toStudyError } from '#client/lib/api/index.ts';
import { configurationWaits } from '#client/lib/configuration-wait.tsx';
import { useI18n } from '#client/lib/i18n.tsx';

import { useModelRequest } from './model-request';
import { providerFailure } from './status';

/** Observes durable completion; committed server revisions update the title everywhere. */
export function useRegenerateNoteTitle(id: NoteId) {
  const model = useModelRequest('tiny');
  const { t } = useI18n();
  const [requestId, setRequestId] = useState<string>();
  const handled = useRef<string | undefined>(undefined);
  const mutation = useMutation(orpc.notes.requestTitle.mutationOptions());
  const execution = useQuery(
    orpc.workflows.executions.queryOptions({
      input: requestId === undefined ? skipToken : { correlationId: requestId, limit: 30 }
    })
  );
  const completed = execution.data?.items.find(
    (item) => item.status === 'completed' || item.status === 'cancelled'
  );
  const report = useCallback(
    (kind: ErrorKind | null, cause: StaticMessageKey | undefined = providerFailure(kind)) => {
      const settings = aiSettingsHelp(kind);

      toastManager.add({
        title: t('TitleGenerationFailed'),
        description: t(cause ?? 'TitleGenerationError'),
        type: 'error',
        ...(settings && {
          actionProps: { children: t('AiReadinessOpenSettings'), onClick: openAiSettings }
        })
      });
    },
    [t]
  );

  useEffect(() => {
    if (!requestId || !completed || handled.current === requestId) return;

    handled.current = requestId;

    if (completed.outcome === 'failure') report(completed.failureKind);
  }, [completed, requestId, report]);
  const pending = mutation.isPending || (requestId !== undefined && !completed);
  const wait = pending
    ? execution.data?.items.find((item) => item.configurationWaitReason)?.configurationWaitReason
    : undefined;
  const request = model.request(() =>
    mutation.mutate(
      { noteId: id },
      {
        onSuccess: (value) => setRequestId(value.requestId),
        // A request without an answer says nothing about the provider.
        onError: (error) => {
          const { kind } = toStudyError(error);

          report(kind, kind === 'transient' ? 'TitleGenerationError' : undefined);
        }
      }
    )
  );

  return {
    ...request,
    ...(pending && { disabled: true }),
    ...(wait && {
      disabled: false,
      reason: configurationWaits[wait],
      popup: 'dialog' as const,
      run: openAiSettings
    }),
    paused: !!wait,
    working: pending && !wait
  };
}
