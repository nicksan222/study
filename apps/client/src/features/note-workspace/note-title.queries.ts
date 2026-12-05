import type { NoteId } from '@study/server/api';
import { toastManager } from '@study/ui';
import { skipToken, useMutation, useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';

import { useAiReadiness } from '#client/lib/ai-readiness.ts';
import { orpc } from '#client/lib/api/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';

/** Observes durable completion; committed server revisions update the title everywhere. */
export function useRegenerateNoteTitle(id: NoteId) {
  const readiness = useAiReadiness('tiny');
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
    () =>
      toastManager.add({
        title: t('NoteActionErrorTitle'),
        description: t('TitleGenerationError'),
        type: 'error'
      }),
    [t]
  );

  useEffect(() => {
    if (!requestId || !completed || handled.current === requestId) return;

    handled.current = requestId;

    if (completed.outcome === 'failure') report();
  }, [completed, requestId, report]);
  const pending = mutation.isPending || (requestId !== undefined && !completed);

  return {
    pending,
    readiness,
    regenerate: () => {
      if (readiness !== 'ready' || pending) return;

      mutation.mutate(
        { noteId: id },
        { onSuccess: (value) => setRequestId(value.requestId), onError: report }
      );
    }
  };
}
