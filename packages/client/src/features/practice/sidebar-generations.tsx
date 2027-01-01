import {
  CloseIcon,
  OpenIcon,
  QuizIcon,
  FlashcardsIcon,
  StopIcon,
  WorkActivityIcon,
  RetryIcon,
  SettingsIcon
} from '@study/icons';
import type { ErrorKind, ProjectId, MaterialGenerationSnapshot, Project } from '@study/server/api';
import {
  Button,
  ContextMenu,
  ContextMenuTrigger,
  ContextMenuPopup,
  ContextMenuItem,
  ContextMenuSeparator,
  ErrorState,
  IconButton,
  Sidebar
} from '@study/ui';
import { skipToken, useQuery } from '@tanstack/react-query';
import { Link, useRouter } from '@tanstack/react-router';
import { useState } from 'react';

import { AiFailureActions, aiFailures, needsAiSettings } from '#client/lib/ai-failure.tsx';
import { openAiSettings } from '#client/lib/ai-settings-dialog.ts';
import { orpc } from '#client/lib/api/index.ts';
import { appUrl } from '#client/lib/context-menu.ts';
import { useI18n } from '#client/lib/i18n.tsx';

import { AgentActivity, AgentActivityDetails, generationFailures } from '../agent-progress';
import { CopySubmenu } from '../note-workspace/copy-submenu';
import { useGenerationControls } from './sidebar-generations.queries';

type Generation = MaterialGenerationSnapshot;

export const generationKinds = {
  flashcards: {
    Icon: FlashcardsIcon,
    label: 'Flashcards',
    kind: 'PracticeGenerationKindFlashcards'
  },
  quiz: { Icon: QuizIcon, label: 'SidebarQuiz', kind: 'PracticeGenerationKindQuiz' }
} as const;

/** A repeated request is only rejected as invalid when its stored sources can't be used any more. */
function failureReason(cause: ErrorKind, refused: boolean) {
  return generationFailures[refused && cause === 'invalid_input' ? 'not_found' : cause];
}

/** What stopped a generation: its own failure, or why the server declined to repeat it. */
export function useGenerationFailure(failure: ErrorKind | null, refusal: ErrorKind | null) {
  const { t } = useI18n();
  const cause = failure && (refusal ?? failure);
  const reason = cause && t(failureReason(cause, refusal !== null));

  return {
    cause,
    reason: reason && refusal ? `${t('PracticeGenerationRetryRefused')} ${reason}` : reason,
    /**
     * Offers the same setup again, unless it held too little new practice or the server declined
     * its sources.
     */
    kept: cause !== 'not_enough' && (refusal === null || refusal in aiFailures)
  };
}

/** Recover background practice work from persisted requests, including after navigation. */
export function PracticeSidebarGenerations({
  project,
  subjects,
  query,
  enabled
}: {
  project?: ProjectId;
  subjects: readonly Project[];
  query: string;
  enabled: boolean;
}) {
  const { t } = useI18n();
  const state = useQuery(
    orpc.materials.activeMaterialGenerations.queryOptions({
      input: enabled ? { projectId: project } : skipToken
    })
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
  subjects: readonly Project[];
  scoped: boolean;
}) {
  const { t } = useI18n();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const location = {
    to: '/practice/generations/$requestId',
    params: { requestId: generation.id },
    search: { project: String(generation.projectId) }
  } as const;
  const { stop, retry, stopGeneration, retryGeneration } = useGenerationControls(generation.id);
  const { cause, reason, kept } = useGenerationFailure(
    retry.isPending ? null : generation.errorKind,
    retry.refusal
  );
  const owner = subjects.find((subject) => subject.id === generation.projectId);
  const { Icon, label, kind } = generationKinds[generation.kind];
  const activity = generationActivity({
    stopping: stop.isPending,
    cause,
    retrying: retry.isPending
  });
  const troubled = stop.isError || retry.isError;
  const status = t(
    generationLabel(activity.label, { cause, stop: stop.isError, retry: retry.isError })
  );
  const actions = {
    cause,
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
            label={<Link {...location}>{generation.title}</Link>}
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
        <GenerationMenu {...actions} location={location} onDetails={() => setDetailsOpen(true)} />
      </ContextMenu>
      <AgentActivityDetails
        correlationId={generation.id}
        title={t('PracticeGenerationDetailsTitle', { title: generation.title, kind: t(kind) })}
        status={activity.status}
        open={detailsOpen}
        onOpenChange={setDetailsOpen}
        footer={<GenerationDetailsFooter {...actions} />}
      >
        <GenerationFailureDetails
          reason={reason}
          kept={kept}
          retry={retry.isError}
          stop={stop.isError}
        />
      </AgentActivityDetails>
    </Sidebar.NoteEntry>
  );
}

type GenerationActions = {
  cause: ErrorKind | null;
  busy: boolean;
  title: string;
  onRetry: () => void;
  onStop: () => void;
};

/** The generation's destinations, then the same retry and stop the row offers. */
function GenerationMenu({
  cause,
  busy,
  title,
  onRetry,
  onStop,
  location,
  onDetails
}: GenerationActions & {
  location: {
    to: '/practice/generations/$requestId';
    params: { requestId: string };
    search: { project: string };
  };
  onDetails: () => void;
}) {
  const { t } = useI18n();
  const router = useRouter();

  return (
    <ContextMenuPopup>
      <ContextMenuItem render={<Link {...location} />}>
        <OpenIcon aria-hidden="true" />
        {t('PracticeOpenGeneration')}
      </ContextMenuItem>
      <ContextMenuItem onClick={onDetails}>
        <WorkActivityIcon aria-hidden="true" />
        {t('AgentActivityDetails')}
      </ContextMenuItem>
      {needsAiSettings(cause) && <AiSettingsMenuItem />}
      {cause && (
        <ContextMenuItem disabled={busy} onClick={onRetry}>
          <RetryIcon aria-hidden="true" />
          {t('PracticeGenerationRetryAction')}
        </ContextMenuItem>
      )}
      {cause === 'rate_limited' && <AiSettingsMenuItem />}
      <CopySubmenu
        choices={[
          { label: 'CopyLink', value: appUrl(router.buildLocation(location).href) },
          { label: 'CopyTitle', value: title }
        ]}
      />
      <ContextMenuSeparator />
      <ContextMenuItem disabled={busy} onClick={onStop}>
        {cause ? <CloseIcon aria-hidden="true" /> : <StopIcon aria-hidden="true" />}
        {t(cause ? 'PracticeGenerationDismiss' : 'PracticeGenerationStopAction')}
      </ContextMenuItem>
    </ContextMenuPopup>
  );
}

function AiSettingsMenuItem() {
  const { t } = useI18n();

  return (
    <ContextMenuItem onClick={openAiSettings}>
      <SettingsIcon aria-hidden="true" />
      {t('AiReadinessOpenSettings')}
    </ContextMenuItem>
  );
}

function GenerationControls({ cause, busy, title, onRetry, onStop }: GenerationActions) {
  const { t } = useI18n();

  return (
    <>
      {cause && (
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
      {cause ? (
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

function GenerationDetailsFooter({ cause, busy, onRetry, onStop }: GenerationActions) {
  const { t } = useI18n();
  // A failed generation has nothing left to stop, so the same action dismisses it.
  const stop = (
    <Button variant="outline" disabled={busy} onClick={onStop}>
      {!cause && <StopIcon aria-hidden="true" />}
      {t(cause ? 'PracticeGenerationDismiss' : 'PracticeGenerationStopAction')}
    </Button>
  );

  if (!cause) return stop;

  return (
    <AiFailureActions
      kind={cause}
      size="default"
      retry={{
        label: t('PracticeGenerationRetryAction'),
        variant: cause === 'not_enough' ? 'outline' : undefined,
        disabled: busy,
        onClick: onRetry
      }}
    >
      {stop}
    </AiFailureActions>
  );
}

function generationActivity({
  stopping,
  cause,
  retrying
}: {
  stopping: boolean;
  cause: ErrorKind | null;
  retrying: boolean;
}) {
  if (stopping) return { label: 'PracticeGenerationStopping', status: 'stopping' } as const;

  if (needsAiSettings(cause)) return { label: 'SidebarAiSettings', status: 'failed' } as const;

  if (cause) return { label: 'PracticeGenerationFailedStatus', status: 'failed' } as const;

  if (retrying) return { label: 'PracticeGenerationRetrying', status: 'waiting' } as const;

  return { label: 'PracticeGenerationRunning', status: 'running' } as const;
}

function generationLabel(
  label: ReturnType<typeof generationActivity>['label'],
  { cause, stop, retry }: { cause: ErrorKind | null; stop: boolean; retry: boolean }
) {
  if (stop) return cause ? 'PracticeGenerationDismissStatus' : 'PracticeGenerationStopStatus';

  if (retry) return 'PracticeGenerationRetryStatus';

  return label;
}

function GenerationFailureDetails({
  reason,
  kept,
  retry,
  stop
}: {
  reason: string | null;
  kept: boolean;
  retry: boolean;
  stop: boolean;
}) {
  const { t } = useI18n();

  return (
    <>
      {reason && (
        <ErrorState
          layout="callout"
          title={t('PracticeGenerationFailed')}
          description={kept ? `${reason} ${t('PracticeGenerationFailedKept')}` : reason}
        />
      )}
      {retry && (
        <ErrorState
          layout="compact"
          title={t('PracticeGenerationRetryError')}
          description={t('PracticeGenerationRetryErrorDescription')}
        />
      )}
      {stop && (
        <ErrorState
          layout="compact"
          title={t(reason ? 'PracticeGenerationDismissError' : 'PracticeGenerationStopError')}
        />
      )}
    </>
  );
}
