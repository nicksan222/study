import type { Short, ShortId, ShortRequest } from '@study/server/api';
import {
  Button,
  ErrorState,
  Loading,
  RetryButton,
  ShortPlayer,
  ShortQuestionCard,
  ShortsNotice,
  StateMessage
} from '@study/ui';
import { memo, useState } from 'react';

import {
  AiFailureActions,
  aiFailureMessage,
  aiSettingsHelp,
  providerRefusal
} from '#client/lib/ai-failure.tsx';
import { AiReadinessNotice } from '#client/lib/ai-readiness-notice.tsx';
import { useAiReadiness } from '#client/lib/ai-readiness.ts';
import { useI18n } from '#client/lib/i18n.tsx';

import { AgentActivity } from '../agent-progress';
import { shortsFailures } from './labels.ts';
import {
  useRedrawShort,
  useShortPoster,
  useShortRequestControls,
  useShortVideo
} from './shorts.queries.ts';
import type { FeedStop } from './slides.ts';

/** What a slide shows of its short, and how the feed is playing. */
export type StageView = Readonly<{
  active: boolean;
  /** Whether it holds its video, and not only a picture of it. */
  loaded: boolean;
  /** While something covers the slide on screen. */
  paused: boolean;
  muted: boolean;
  onMutedChange: (muted: boolean) => void;
  /** Its video began to play, or waits for the student to start it. */
  onSeen: (short: ShortId) => void;
}>;

export function WritingStage({ request }: { request: ShortRequest }) {
  return request.status === 'failed' ? (
    <UnwrittenStage request={request} />
  ) : (
    <BeingWrittenStage request={request} />
  );
}

/** A retry refused because of the AI provider says more than the failure it was meant to repair. */
function UnwrittenStage({ request }: { request: ShortRequest }) {
  const { t } = useI18n();
  const { retry, discard } = useShortRequestControls();
  const readiness = useAiReadiness('medium');
  const key = { requestId: request.id };
  const pending = retry.isPending || discard.isPending;
  const refusal = providerRefusal(retry.error);
  const kind = refusal ?? request.errorKind ?? 'internal';

  return (
    <ShortsNotice>
      <ErrorState
        layout="page"
        title={t('ShortsWritingFailed')}
        description={t(shortsFailures[kind])}
        action={
          <AiFailureActions
            kind={kind}
            retry={{
              label: t('Retry'),
              disabled: pending || readiness !== 'ready',
              onClick: () => retry.mutate(key)
            }}
          >
            <Button
              variant="outline"
              size="sm"
              disabled={pending}
              onClick={() => discard.mutate(key)}
            >
              {t('ShortsDiscard')}
            </Button>
          </AiFailureActions>
        }
      />
      <p>{request.topic}</p>
      <AiReadinessNotice tier="medium" state={readiness} failure={kind} />
      {(discard.isError || (retry.isError && !refusal)) && (
        <ErrorState layout="inline" title={t('ActionError')} />
      )}
    </ShortsNotice>
  );
}

function BeingWrittenStage({ request }: { request: ShortRequest }) {
  const { t } = useI18n();
  const { discard } = useShortRequestControls();

  return (
    <ShortsNotice>
      <AgentActivity correlationId={request.id} label={t('ShortsWriting')} status="running" />
      <p>{request.topic}</p>
      <p>{t('ShortsEndless')}</p>
      <Button
        variant="outline"
        size="sm"
        disabled={discard.isPending}
        onClick={() => discard.mutate({ requestId: request.id })}
      >
        {t('PracticeGenerationStopShort')}
      </Button>
      {discard.isError && <ErrorState layout="inline" title={t('ActionError')} />}
    </ShortsNotice>
  );
}

/** Every question of the feed stays mounted, since it holds the answer given to it. */
export const QuestionStage = memo(function QuestionStage({
  question
}: {
  question: NonNullable<Short['question']>;
}) {
  const { t } = useI18n();

  return (
    <ShortQuestionCard
      heading={t('ShortsQuestion')}
      question={question.question}
      options={question.options}
      answer={question.answer - 1}
      labels={{
        right: t('ShortsQuestionRight'),
        wrong: t('ShortsQuestionWrong', { answer: question.options[question.answer - 1] ?? '' })
      }}
    />
  );
});

export function UnloadedStage({
  title,
  retry
}: Readonly<{ title: 'ShortsOlderError' | 'ShortsNewerError'; retry: () => void }>) {
  const { t } = useI18n();

  return (
    <ShortsNotice>
      <ErrorState
        layout="page"
        title={t(title)}
        action={<StageRetry label={t('Retry')} onClick={retry} />}
      />
    </ShortsNotice>
  );
}

export const stopTitles = {
  nothing_to_read: 'ShortsNothingToReadTitle',
  error: 'ShortsMoreError',
  not_ready: 'ShortsPausedTitle'
} as const satisfies Record<FeedStop['reason'], string>;

/** The end of a feed that cannot go on by itself, and what would let it. */
export function StoppedStage({ stop, retry }: Readonly<{ stop: FeedStop; retry: () => void }>) {
  const { t } = useI18n();
  const title = t(stopTitles[stop.reason]);

  if (stop.reason === 'error') {
    // An unanswered request says nothing about the provider.
    const cause = aiSettingsHelp(stop.kind) ? aiFailureMessage(stop.kind) : undefined;

    return (
      <ShortsNotice>
        <ErrorState
          layout="page"
          title={title}
          description={cause && t(cause)}
          action={
            <AiFailureActions kind={stop.kind} retry={{ label: t('Retry'), onClick: retry }} />
          }
        />
      </ShortsNotice>
    );
  }

  if (stop.reason === 'not_ready')
    return (
      <ShortsNotice>
        <StateMessage tone="empty" art="cards" title={title} body={t('ShortsEndless')} />
        <AiReadinessNotice tier="medium" state={stop.readiness} />
      </ShortsNotice>
    );

  return (
    <ShortsNotice>
      <StateMessage
        tone="empty"
        art="cards"
        title={title}
        body={t('ShortsNothingToReadBody')}
        actions={<StageRetry label={t('Retry')} onClick={retry} />}
      />
    </ShortsNotice>
  );
}

/** A short with a video stays playable while it is drawn again, and if that fails. */
export function ShortStage({ short, view }: { short: Short; view: StageView }) {
  const { t } = useI18n();
  const redraw = useRedrawShort();

  if (short.durationMs !== null) return <VideoStage short={short} view={view} />;

  if (short.status === 'rendering')
    return (
      <ShortsNotice>
        <Loading label={t('ShortsDrawing')} />
        <p>{t('ShortsDrawingBody')}</p>
      </ShortsNotice>
    );

  return (
    <ShortsNotice>
      <ErrorState
        layout="page"
        title={t('ShortsDrawingFailed')}
        description={t('ShortsDrawingFailedBody')}
        action={
          <StageRetry
            label={t('ShortsDrawAgain')}
            disabled={redraw.isPending}
            onClick={() => redraw.mutate({ id: short.id, style: short.style })}
          />
        }
      />
      {redraw.isError && <ErrorState layout="inline" title={t('ActionError')} />}
    </ShortsNotice>
  );
}

type PlayedShort = Readonly<{ short: Short; view: StageView }>;

function VideoStage({ short, view }: PlayedShort) {
  const poster = useShortPoster(short);
  const Stage = view.loaded ? LoadedVideo : Player;

  return <Stage short={short} view={view} poster={poster} />;
}

function LoadedVideo({
  short,
  view,
  poster
}: PlayedShort & Readonly<{ poster: string | undefined }>) {
  const { t } = useI18n();
  const video = useShortVideo(short);
  const [unplayable, setUnplayable] = useState<string>();

  if (video.isError || (video.url !== undefined && video.url === unplayable))
    return (
      <ShortsNotice>
        <ErrorState
          layout="page"
          title={t('ShortsVideoError')}
          action={<StageRetry label={t('Retry')} onClick={() => void video.refetch()} />}
        />
      </ShortsNotice>
    );

  return (
    <Player
      short={short}
      view={view}
      src={video.url}
      poster={poster}
      onError={() => setUnplayable(video.url)}
    />
  );
}

function Player({
  short,
  view,
  src,
  poster,
  onError
}: PlayedShort &
  Readonly<{
    src?: string | undefined;
    poster: string | undefined;
    onError?: () => void;
  }>) {
  const { t } = useI18n();

  return (
    <ShortPlayer
      src={src}
      poster={poster}
      active={view.active}
      paused={view.paused}
      muted={view.muted}
      voiced={short.voiced}
      labels={{
        play: t('ShortsPlay'),
        pause: t('ShortsPause'),
        replay: t('ShortsReplay'),
        position: t('ShortsPosition'),
        soundOn: t('ShortsSoundOn'),
        soundOff: t('ShortsSoundOff')
      }}
      onMutedChange={view.onMutedChange}
      onSeen={() => view.onSeen(short.id)}
      onError={onError}
    />
  );
}

function StageRetry(props: Readonly<{ label: string; disabled?: boolean; onClick: () => void }>) {
  return <RetryButton variant="default" size="sm" {...props} />;
}
