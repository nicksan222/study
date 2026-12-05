import { StopIcon } from '@study/icons';
import { sourceCount } from '@study/localization';
import type { ErrorKind, MaterialGenerationSnapshot, MaterialVersionId } from '@study/server/api';
import {
  Button,
  ErrorState,
  Loading,
  PageOverview,
  RetryButton,
  StateMessage,
  StatusMessage
} from '@study/ui';
import { useQuery } from '@tanstack/react-query';
import { Link, Navigate, useParams, useSearch } from '@tanstack/react-router';

import { orpc } from '#client/lib/api/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';

import { AgentActivityHistory } from '../agent-progress';
import { PracticeSurface } from './landing';
import { generationKinds } from './sidebar-generations';
import { useGenerationControls } from './sidebar-generations.queries';

type Generation = MaterialGenerationSnapshot;

const failures = {
  auth: 'PracticeGenerationFailureAuth',
  cancelled: 'PracticeGenerationFailureCancelled',
  config: 'PracticeGenerationFailureConfig',
  internal: 'PracticeGenerationFailureInternal',
  invalid_input: 'PracticeGenerationFailureInvalidInput',
  model_unavailable: 'PracticeGenerationFailureModelUnavailable',
  not_enough: 'PracticeGenerationFailureNotEnough',
  not_found: 'PracticeGenerationFailureNotFound',
  rate_limited: 'PracticeGenerationFailureRateLimited',
  transient: 'PracticeGenerationFailureTransient',
  unsupported: 'PracticeGenerationFailureUnsupported'
} as const satisfies Record<ErrorKind, string>;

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
  const { t, locale } = useI18n();
  const { stop, retry, stopGeneration, retryGeneration } = useGenerationControls(generation.id);
  const failure = retry.isPending ? null : generation.errorKind;
  const { kind } = generationKinds[generation.kind];

  if (failure)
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
        body={`${t(failures[failure])} ${t('PracticeGenerationFailedKept')}`}
        fact={t('PracticeGenerationKeptSources', {
          sources: sourceCount(locale, generation.inputs.length)
        })}
        actions={
          <>
            <RetryButton
              variant="default"
              size="default"
              label={t('PracticeGenerationRetryAction')}
              disabled={stop.isPending}
              onClick={retryGeneration}
            />
            <Button variant="outline" disabled={stop.isPending} onClick={stopGeneration}>
              {t('PracticeGenerationDismiss')}
            </Button>
          </>
        }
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
      {stop.isError && <ErrorState layout="compact" title={t('PracticeGenerationStopError')} />}
      {retry.isError && (
        <ErrorState
          layout="compact"
          title={t('PracticeGenerationRetryError')}
          description={t('PracticeGenerationRetryErrorDescription')}
        />
      )}
      <StatusMessage>{t('PracticeGenerationStarted')}</StatusMessage>
    </PageOverview.Root>
  );
}
