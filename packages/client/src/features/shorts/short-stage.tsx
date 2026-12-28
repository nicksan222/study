import type { Short, ShortRequest } from '@study/server/api';
import {
  Button,
  ErrorState,
  Loading,
  RetryButton,
  ShortPlayer,
  ShortQuestionCard,
  ShortsNotice
} from '@study/ui';

import { useI18n } from '#client/lib/i18n.tsx';

import { AgentActivity, generationFailures } from '../agent-progress';
import {
  useMarkSeen,
  useRedrawShort,
  useShortPoster,
  useShortRequestControls,
  useShortVideo
} from './shorts.queries.ts';
import type { ShortsFeedSlide } from './slides.ts';

/** How far a slide is from the one on screen, and the sound the feed is playing with. */
export type StageView = Readonly<{
  distance: number;
  muted: boolean;
  onMutedChange: (muted: boolean) => void;
}>;

/** What fills the tall frame of one slide. */
export function SlideStage({ slide, view }: { slide: ShortsFeedSlide; view: StageView }) {
  switch (slide.kind) {
    case 'request':
      return <WritingStage request={slide.request} />;
    case 'question':
      return <QuestionStage question={slide.question} />;
    case 'short':
      return <ShortStage short={slide.short} view={view} />;
  }
}

function WritingStage({ request }: { request: ShortRequest }) {
  const { t } = useI18n();
  const { retry, discard } = useShortRequestControls();
  const key = { requestId: request.id };
  const pending = retry.isPending || discard.isPending;

  if (request.status === 'failed')
    return (
      <ShortsNotice>
        <ErrorState
          layout="compact"
          title={t('ShortsWritingFailed')}
          description={t(generationFailures[request.errorKind ?? 'internal'])}
          action={
            <>
              <RetryButton
                variant="default"
                size="sm"
                label={t('Retry')}
                disabled={pending}
                onClick={() => retry.mutate(key)}
              />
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
      </ShortsNotice>
    );

  return (
    <ShortsNotice>
      <AgentActivity correlationId={request.id} label={t('ShortsWriting')} status="running" />
      <p>{request.topic}</p>
    </ShortsNotice>
  );
}

function QuestionStage({ question }: { question: NonNullable<Short['question']> }) {
  const { t } = useI18n();

  return (
    <ShortQuestionCard
      heading={t('ShortsQuestion')}
      question={question.question}
      options={question.options}
      answer={question.answer - 1}
      labels={{ right: t('ShortsQuestionRight'), wrong: t('ShortsQuestionWrong') }}
    />
  );
}

function ShortStage({ short, view }: { short: Short; view: StageView }) {
  const { t } = useI18n();
  const redraw = useRedrawShort();

  if (short.status === 'rendering')
    return (
      <ShortsNotice>
        <Loading label={t('ShortsDrawing')} />
        <p>{t('ShortsDrawingBody')}</p>
      </ShortsNotice>
    );

  if (short.status === 'failed')
    return (
      <ShortsNotice>
        <ErrorState
          layout="compact"
          title={t('ShortsDrawingFailed')}
          description={t(generationFailures[short.errorKind ?? 'internal'])}
          action={
            <RetryButton
              variant="default"
              size="sm"
              label={t('ShortsDrawAgain')}
              disabled={redraw.isPending}
              onClick={() => redraw.mutate({ id: short.id, style: short.style })}
            />
          }
        />
      </ShortsNotice>
    );

  return <VideoStage short={short} view={view} />;
}

/** Only the slide on screen and the next one hold their video in memory. */
function VideoStage({ short, view }: { short: Short; view: StageView }) {
  const { t } = useI18n();
  const { distance, muted, onMutedChange } = view;
  const video = useShortVideo(short, distance === 0 || distance === 1);
  const poster = useShortPoster(short, Math.abs(distance) <= 2);
  const markSeen = useMarkSeen();

  if (video.isError)
    return (
      <ShortsNotice>
        <ErrorState
          layout="compact"
          title={t('ShortsVideoError')}
          action={
            <RetryButton
              variant="default"
              size="sm"
              label={t('Retry')}
              onClick={() => void video.refetch()}
            />
          }
        />
      </ShortsNotice>
    );

  return (
    <ShortPlayer
      src={video.url}
      poster={poster}
      active={distance === 0}
      muted={muted}
      voiced={short.voiced}
      labels={{
        play: t('ShortsPlay'),
        pause: t('ShortsPause'),
        replay: t('ShortsReplay'),
        position: t('ShortsPosition'),
        soundOn: t('ShortsSoundOn'),
        soundOff: t('ShortsSoundOff')
      }}
      onMutedChange={onMutedChange}
      onFinished={() => {
        if (!short.seen) markSeen.mutate({ id: short.id });
      }}
    />
  );
}
