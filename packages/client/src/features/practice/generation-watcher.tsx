import { toastManager } from '@study/ui';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';

import { aiSettingsHelp } from '#client/lib/ai-failure.tsx';
import { openAiSettings } from '#client/lib/ai-settings-dialog.ts';
import { orpc } from '#client/lib/api/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';

import { generationFailures } from '../agent-progress';

export function GenerationWatcher({ id, settled }: { id: string; settled: (id: string) => void }) {
  const { t } = useI18n();
  const state = useQuery(
    orpc.materials.materialGeneration.queryOptions({ input: { requestId: id } })
  );
  const notified = useRef(false);
  const ready = state.data?.resultVersionId != null;
  const cancelled = state.data?.cancelled;
  const failure = state.data?.errorKind;
  const kind = state.data?.kind;

  useEffect(() => {
    if (notified.current || (!ready && !failure && !cancelled)) return;

    notified.current = true;

    if (ready) toastManager.add({ title: t('QuizGenerateReady'), type: 'success' });
    else if (failure && !cancelled)
      toastManager.add({
        title: t(
          kind === 'quiz' ? 'PracticeGenerationFailedQuiz' : 'PracticeGenerationFailedFlashcards'
        ),
        description: t(generationFailures[failure]),
        type: 'error',
        actionProps: aiSettingsHelp(failure)
          ? {
              children: t('AiReadinessOpenSettings'),
              'aria-haspopup': 'dialog',
              onClick: openAiSettings
            }
          : undefined
      });

    settled(id);
  }, [ready, failure, kind, cancelled, t, id, settled]);

  return null;
}
