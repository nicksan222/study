import type { Short } from '@study/server/api';
import type { ReactNode } from 'react';

import type { useI18n } from '#client/lib/i18n.tsx';

import {
  QuestionStage,
  ShortStage,
  StoppedStage,
  stopTitles,
  UnloadedStage,
  WritingStage
} from './short-stage.tsx';
import type { StageView } from './short-stage.tsx';
import type { ShortsFeedSlide } from './slides.ts';

/** Everything the feed needs to know about one kind of slide. */
interface SlideKind<Slide extends ShortsFeedSlide> {
  /** Names the slide for whoever cannot see it. */
  label(slide: Slide, t: ReturnType<typeof useI18n>['t']): string;
  /** What fills the tall frame. */
  stage(slide: Slide, view: StageView): ReactNode;
  /** The short it is about, for a slide that offers its summary and dialogs. */
  short?(slide: Slide): Short;
  /** The short it plays, which counts towards the ones left to watch. */
  plays?(slide: Slide): Short;
  /** Its stage is too heavy to stay in the page far from the slide on screen. */
  readonly unmountedFarAway?: true;
}

const unloadedTitle = ({ id }: Extract<ShortsFeedSlide, { kind: 'unloaded' }>) =>
  id === 'unloaded-earlier' ? 'ShortsOlderError' : 'ShortsNewerError';

/**
 * How each kind of slide is shown. A new kind is a member of `ShortsFeedSlide` and an entry here;
 * the feed never asks which kind it has.
 */
const slideKinds: {
  readonly [Kind in ShortsFeedSlide['kind']]: SlideKind<Extract<ShortsFeedSlide, { kind: Kind }>>;
} = {
  request: {
    label: ({ request }) => request.topic,
    stage: ({ request }) => <WritingStage request={request} />
  },
  short: {
    label: ({ short }) => short.title,
    stage: ({ short }, view) => <ShortStage short={short} view={view} />,
    short: ({ short }) => short,
    plays: ({ short }) => short,
    unmountedFarAway: true
  },
  question: {
    label: (_slide, t) => t('ShortsQuestion'),
    stage: ({ question }) => <QuestionStage question={question} />,
    short: ({ short }) => short
  },
  unloaded: {
    label: (slide, t) => t(unloadedTitle(slide)),
    stage: (slide) => <UnloadedStage title={unloadedTitle(slide)} retry={slide.retry} />
  },
  stopped: {
    label: ({ reason }, t) => t(stopTitles[reason]),
    stage: ({ reason, retry }) => <StoppedStage reason={reason} retry={retry} />
  }
};

export const slideKindOf = (slide: ShortsFeedSlide): SlideKind<ShortsFeedSlide> =>
  slideKinds[slide.kind];

export const shortOf = (slide: ShortsFeedSlide): Short | undefined =>
  slideKindOf(slide).short?.(slide);

export const playedShort = (slide: ShortsFeedSlide): Short | undefined =>
  slideKindOf(slide).plays?.(slide);
