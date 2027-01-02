import { StopIcon } from '@study/icons';
import type { ErrorKind, MaterialGenerationSnapshot, MaterialVersionId } from '@study/server/api';
import { Button, ErrorState, Loading, PageOverview, StateMessage, StatusMessage } from '@study/ui';
import { useQuery } from '@tanstack/react-query';
import { Link, Navigate, useParams, useSearch } from '@tanstack/react-router';

import { AiFailureActions } from '#client/lib/ai-failure.tsx';
import { orpc } from '#client/lib/api/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';

import { AgentActivityHistory } from '../agent-progress';
import { PracticeSurface } from './landing';
import { PracticeLandingGenerationAction } from './quiz-generation';
import { generationKinds, useGenerationFailure } from './sidebar-generations';
import { useGenerationControls } from './sidebar-generations.queries';

type Generation = MaterialGenerationSnapshot;

/** One practice generation: its steps while it works, and its recovery once it fails. */
export function PracticeGenerationPage() {
  const { t } = useI18n();
  const { requestId } = useParams({ from: '/practice/generations/$requestId' });
  const search = useSearch({ from: '__root__' });
  const state = useQuery(orpc.materials.materialGeneration.queryOptions({ input: { requestId } }));
  const generation = state.data;

  if (!generation)
    return state.isError ? (
      <PracticeSurface title={t('Practice')}>
        <StateMessage
          placement="page"
          tone="error"
          art="cards"
          title={t('PracticeGenerationUnavailable')}
          body={t('PracticeGenerationUnavailableBody')}
          actions={
            <Button variant="outline" render={<Link to="/practice" search={search} />}>
              {t('Practice')}
            </Button>
          }
        />
      </PracticeSurface>
    ) : (
      <Loading label={t('PracticeGenerationOpening')} />
    );

  if (generation.cancelled)
    return <Navigate to="/practice" search={{ project: String(generation.projectId) }} replace />;

  if (generation.resultVersionId !== null)
    return <GeneratedMaterial generation={generation} version={generation.resultVersionId} />;

  const { Icon, label } = generationKinds[generation.kind];

  return (
    <PracticeSurface
      project={generation.projectId}
      icon={<Icon aria-hidden="true" />}
      kind={t(label)}
      title={generation.title}
    >
      <GenerationProgress key={generation.id} generation={generation} />
    </PracticeSurface>
  );
}

/** A published generation continues in the material it created. */
function GeneratedMaterial({
  generation,
  version
}: {
  generation: Generation;
  version: MaterialVersionId;
}) {
  const { t } = useI18n();
  const state = useQuery(orpc.materials.version.queryOptions({ input: { id: version } }));
  const search = { project: String(generation.projectId) };

  if (state.data)
    return (
      <Navigate
        to={generation.kind === 'quiz' ? '/practice/$materialId' : '/flashcards/$materialId'}
        params={{ materialId: String(state.data.material_id) }}
        search={search}
        replace
      />
    );

  if (state.isError) return <Navigate to="/practice" search={search} replace />;

  return <Loading label={t('PracticeGenerationOpening')} />;
}

function GenerationProgress({ generation }: { generation: Generation }) {
  const { t } = useI18n();
  const controls = useGenerationControls(generation.id);
  const { stop, retry, stopGeneration } = controls;
  const failure = retry.isPending ? null : generation.errorKind;
  const { kind } = generationKinds[generation.kind];
  const { cause, reason, kept } = useGenerationFailure(failure, retry.refusal);

  if (cause)
    return (
      <GenerationFailure
        generation={generation}
        cause={cause}
        reason={reason}
        kept={kept}
        controls={controls}
      />
    );

  return (
    <PageOverview.Root>
      <PageOverview.Heading>
        <PageOverview.Intro>
          <PageOverview.Title>
            {t('PracticeGenerationDetailsTitle', { title: generation.title, kind: t(kind) })}
          </PageOverview.Title>
        </PageOverview.Intro>
        <PageOverview.Actions>
          <Button variant="outline" disabled={stop.isPending} onClick={stopGeneration}>
            <StopIcon aria-hidden="true" />
            {t('PracticeGenerationStopAction')}
          </Button>
        </PageOverview.Actions>
      </PageOverview.Heading>
      <AgentActivityHistory
        correlationId={generation.id}
        status={retry.isPending ? 'waiting' : stop.isPending ? 'stopping' : 'running'}
      />
      <GenerationControlError stop={stop} retry={retry} title="PracticeGenerationStopError" />
      <StatusMessage>{t('PracticeGenerationStarted')}</StatusMessage>
    </PageOverview.Root>
  );
}

/** A stop or retry that failed, kept apart from what happened to the generation itself. */
function GenerationControlError({
  stop,
  retry,
  title
}: Pick<ReturnType<typeof useGenerationControls>, 'stop' | 'retry'> & {
  title: 'PracticeGenerationStopError' | 'PracticeGenerationDismissError';
}) {
  const { t } = useI18n();

  // Retrying clears a failed stop, so a failed stop is always the later of the two.
  if (stop.isError) return <ErrorState layout="compact" title={t(title)} />;

  if (!retry.isError) return null;

  return (
    <ErrorState
      layout="compact"
      title={t('PracticeGenerationRetryError')}
      description={t('PracticeGenerationRetryErrorDescription')}
    />
  );
}

/**
 * Why a generation failed, and the choice between repeating and dismissing it. Too little new
 * practice needs other sources or fewer items, so a new request leads there.
 */
function GenerationFailure({
  generation,
  cause,
  reason,
  kept,
  controls: { stop, retry, stopGeneration, retryGeneration }
}: {
  generation: Generation;
  cause: ErrorKind;
  reason: string | null;
  kept: boolean;
  controls: ReturnType<typeof useGenerationControls>;
}) {
  const { t } = useI18n();

  return (
    <StateMessage
      placement="page"
      tone="error"
      art="cards"
      title={t(
        generation.kind === 'quiz'
          ? 'PracticeGenerationFailedQuiz'
          : 'PracticeGenerationFailedFlashcards'
      )}
      body={kept ? `${reason} ${t('PracticeGenerationFailedKept')}` : reason}
      notice={
        <GenerationControlError stop={stop} retry={retry} title="PracticeGenerationDismissError" />
      }
      actions={
        <>
          {cause === 'not_enough' && (
            <PracticeLandingGenerationAction projectId={generation.projectId} />
          )}
          <AiFailureActions
            kind={cause}
            size="default"
            retry={{
              label: t('PracticeGenerationRetryAction'),
              variant: cause === 'not_enough' ? 'outline' : undefined,
              disabled: stop.isPending,
              onClick: retryGeneration
            }}
          >
            <Button variant="outline" disabled={stop.isPending} onClick={stopGeneration}>
              {t('PracticeGenerationDismiss')}
            </Button>
          </AiFailureActions>
        </>
      }
    />
  );
}
