import type { ProjectId, materialGenerationSnapshotSchema } from '@study/contracts';
import { rpc } from '@study/contracts/react';
import {
  CloseIcon,
  QuizIcon,
  FlashcardsIcon,
  StopIcon,
  WorkActivityIcon,
  RetryIcon
} from '@study/icons';
import {
  Button,
  ContextMenu,
  ContextMenuTrigger,
  ContextMenuPopup,
  ContextMenuItem,
  ErrorState,
  IconButton,
  RetryButton,
  Sidebar
} from '@study/ui';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';

import { useI18n } from '#client/lib/i18n.tsx';
import type { Subjects } from '#client/lib/study-client/types.ts';

import { AgentActivity, AgentActivityDetails } from '../agent-progress';
import { useGenerationRetry } from './sidebar-generations.queries';

type Generation = typeof materialGenerationSnapshotSchema.Type;

export const generationKinds = {
  flashcards: {
    Icon: FlashcardsIcon,
    label: 'Flashcards',
    kind: 'PracticeGenerationKindFlashcards'
  },
  quiz: { Icon: QuizIcon, label: 'SidebarQuiz', kind: 'PracticeGenerationKindQuiz' }
} as const;

/** Recover background practice work from persisted requests, including after navigation. */
export function PracticeSidebarGenerations({
  project,
  subjects,
  query,
  enabled
}: {
  project?: ProjectId;
  subjects: Subjects;
  query: string;
  enabled: boolean;
}) {
  const { t } = useI18n();
  const state = rpc.materials.activeMaterialGenerations.useQuery(
    { projectId: project },
    { enabled }
  );

  if (!enabled || (!state.isError && !state.data?.length)) return null;

  return (
    <Sidebar.Items aria-label={t('PracticeGenerationRunning')}>
      {state.isError && (
        <Sidebar.Message role="alert">{t('PracticeGenerationLoadError')}</Sidebar.Message>
      )}
      {(state.data ?? [])
        .filter((item) => item.title.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
        .map((generation) => (
          <GenerationCard
            key={generation.id}
            generation={generation}
            subjects={subjects}
            scoped={project !== undefined}
          />
        ))}
    </Sidebar.Items>
  );
}

function GenerationCard({
  generation,
  subjects,
  scoped
}: {
  generation: Generation;
  subjects: Subjects;
  scoped: boolean;
}) {
  const { t } = useI18n();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const stop = rpc.materials.cancelMaterialGeneration.useMutation();
  const retry = useGenerationRetry(generation.id);
  const failed = generation.errorKind !== null && !retry.isPending;
  const owner = subjects.find((subject) => subject.id === generation.projectId);
  const { Icon, label, kind } = generationKinds[generation.kind];
  const stopGeneration = () => void stop.mutate({ requestId: generation.id }).catch(() => {});
  const retryGeneration = () => {
    stop.reset();
    retry.retry();
  };
  const activity = generationActivity({
    stopping: stop.isPending,
    failed,
    retrying: retry.isPending
  });
  const troubled = stop.isError || retry.isError;
  const status = t(generationLabel(activity.label, stop.isError, retry.isError));
  const actions = {
    failed,
    busy: stop.isPending,
    title: generation.title,
    onRetry: retryGeneration,
    onStop: stopGeneration
  };

  return (
    <Sidebar.NoteEntry>
      <ContextMenu>
        <ContextMenuTrigger render={<div />}>
          <Sidebar.Item
            label={
              <Link
                to="/practice/generations/$requestId"
                params={{ requestId: generation.id }}
                search={{ project: String(generation.projectId) }}
              >
                {generation.title}
              </Link>
            }
            activity={activity.status === 'failed' || troubled ? 'attention' : activity.status}
            context={scoped || !owner ? t(label) : owner.name}
            icon={<Icon aria-hidden="true" />}
            description={
              <AgentActivity
                correlationId={generation.id}
                label={status}
                status={troubled ? 'failed' : activity.status}
                action={<GenerationControls {...actions} />}
              />
            }
            title={generation.title}
            render={<div />}
          />
        </ContextMenuTrigger>
        <ContextMenuPopup>
          <ContextMenuItem onClick={() => setDetailsOpen(true)}>
            <WorkActivityIcon aria-hidden="true" />
            {t('AgentActivityDetails')}
          </ContextMenuItem>
          <ContextMenuItem disabled={stop.isPending} onClick={stopGeneration}>
            {failed ? <CloseIcon aria-hidden="true" /> : <StopIcon aria-hidden="true" />}
            {t(failed ? 'PracticeGenerationDismiss' : 'PracticeGenerationStopAction')}
          </ContextMenuItem>
        </ContextMenuPopup>
      </ContextMenu>
      <AgentActivityDetails
        correlationId={generation.id}
        title={t('PracticeGenerationDetailsTitle', { title: generation.title, kind: t(kind) })}
        status={activity.status}
        open={detailsOpen}
        onOpenChange={setDetailsOpen}
        footer={<GenerationDetailsFooter {...actions} />}
      >
        <GenerationFailureDetails failed={failed} retry={retry.isError} stop={stop.isError} />
      </AgentActivityDetails>
    </Sidebar.NoteEntry>
  );
}

type GenerationActions = {
  failed: boolean;
  busy: boolean;
  title: string;
  onRetry: () => void;
  onStop: () => void;
};

function GenerationControls({ failed, busy, title, onRetry, onStop }: GenerationActions) {
  const { t } = useI18n();

  return (
    <>
      {failed && (
        <IconButton
          label={t('Retry')}
          variant="ghost-muted"
          size="icon-tiny"
          disabled={busy}
          onClick={onRetry}
        >
          <RetryIcon aria-hidden="true" />
        </IconButton>
      )}
      {/* A failed generation has nothing left to stop, so the same action dismisses it. */}
      {failed ? (
        <IconButton
          label={t('PracticeGenerationDismissTitle', { title })}
          variant="ghost-muted"
          size="icon-tiny"
          disabled={busy}
          onClick={onStop}
        >
          <CloseIcon aria-hidden="true" />
        </IconButton>
      ) : (
        <Button
          aria-label={t('PracticeGenerationStop', { title })}
          variant="ghost-muted"
          size="micro"
          disabled={busy}
          onClick={onStop}
        >
          <StopIcon aria-hidden="true" />
          {t('PracticeGenerationStopShort')}
        </Button>
      )}
    </>
  );
}

function GenerationDetailsFooter({ failed, busy, onRetry, onStop }: GenerationActions) {
  const { t } = useI18n();

  return (
    <>
      <Button variant="outline" disabled={busy} onClick={onStop}>
        {!failed && <StopIcon aria-hidden="true" />}
        {/* A failed generation has nothing left to stop, so the same action dismisses it. */}
        {t(failed ? 'PracticeGenerationDismiss' : 'PracticeGenerationStopAction')}
      </Button>
      {failed && (
        <RetryButton
          variant="default"
          size="default"
          label={t('PracticeGenerationRetryAction')}
          disabled={busy}
          onClick={onRetry}
        />
      )}
    </>
  );
}

function generationActivity({
  stopping,
  failed,
  retrying
}: {
  stopping: boolean;
  failed: boolean;
  retrying: boolean;
}) {
  if (stopping) return { label: 'PracticeGenerationStopping', status: 'stopping' } as const;

  if (failed) return { label: 'PracticeGenerationFailedStatus', status: 'failed' } as const;

  if (retrying) return { label: 'PracticeGenerationRetrying', status: 'waiting' } as const;

  return { label: 'PracticeGenerationRunning', status: 'running' } as const;
}

function generationLabel(
  label: ReturnType<typeof generationActivity>['label'],
  stop: boolean,
  retry: boolean
) {
  if (stop) return 'PracticeGenerationStopStatus';

  if (retry) return 'PracticeGenerationRetryStatus';

  return label;
}

function GenerationFailureDetails({
  failed,
  retry,
  stop
}: {
  failed: boolean;
  retry: boolean;
  stop: boolean;
}) {
  const { t } = useI18n();

  return (
    <>
      {failed && (
        <ErrorState
          layout="callout"
          title={t('PracticeGenerationFailed')}
          description={t('PracticeGenerationFailedDescription')}
        />
      )}
      {retry && (
        <ErrorState
          layout="compact"
          title={t('PracticeGenerationRetryError')}
          description={t('PracticeGenerationRetryErrorDescription')}
        />
      )}
      {stop && <ErrorState layout="compact" title={t('PracticeGenerationStopError')} />}
    </>
  );
}
