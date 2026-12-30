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

import { useI18n } from '#client/lib/i18n.tsx';

import { AgentActivity, generationFailures } from '../agent-progress';
import {
  useRedrawShort,
  useShortPoster,
  useShortRequestControls,
  useShortVideo
} from './shorts.queries.ts';
import type { StopReason } from './slides.ts';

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
  const { t } = useI18n();
  const { retry, discard } = useShortRequestControls();
  const key = { requestId: request.id };
  const pending = retry.isPending || discard.isPending;
  const failure = (retry.isError || discard.isError) && (
    <ErrorState layout="inline" title={t('ActionError')} />
  );

  if (request.status === 'failed')
    return (
      <ShortsNotice>
        <ErrorState
          layout="page"
          title={t('ShortsWritingFailed')}
          description={t(generationFailures[request.errorKind ?? 'internal'])}
          action={
            <>
              <StageRetry label={t('Retry')} disabled={pending} onClick={() => retry.mutate(key)} />
              <Button
                variant="outline"
                size="sm"
                disabled={pending}
                onClick={() => discard.mutate(key)}
              >
                {t('ShortsDiscard')}
              </Button>
            </>
          }
        />
        <p>{request.topic}</p>
        {failure}
      </ShortsNotice>
    );

  return (
    <ShortsNotice>
      <AgentActivity correlationId={request.id} label={t('ShortsWriting')} status="running" />
      <p>{request.topic}</p>
      <p>{t('ShortsEndless')}</p>
      <Button variant="outline" size="sm" disabled={pending} onClick={() => discard.mutate(key)}>
        {t('PracticeGenerationStopShort')}
      </Button>
      {failure}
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
  error: 'ShortsMoreError'
} as const satisfies Record<StopReason, string>;

/** The end of a feed that cannot go on by itself, and what would let it. */
export function StoppedStage({
  reason,
  retry
}: Readonly<{ reason: StopReason; retry: () => void }>) {
  const { t } = useI18n();
  const title = t(stopTitles[reason]);
  const action = <StageRetry label={t('Retry')} onClick={retry} />;

  if (reason === 'error')
    return (
      <ShortsNotice>
        <ErrorState layout="page" title={title} action={action} />
      </ShortsNotice>
    );

  return (
    <ShortsNotice>
      <StateMessage
        tone="empty"
        art="cards"
        title={title}
        body={t('ShortsNothingToReadBody')}
        actions={action}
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
