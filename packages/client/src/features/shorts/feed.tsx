import type { ProjectId } from '@study/server/api';
import { ErrorState, Loading, RetryButton, ShortsFeed, StateMessage } from '@study/ui';
import type { ShortsSlide } from '@study/ui';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { useI18n } from '#client/lib/i18n.tsx';

import { ShortSummary } from './short-about.tsx';
import type { RenderEvidence } from './short-about.tsx';
import { SlideStage } from './short-stage.tsx';
import type { StageView } from './short-stage.tsx';
import { useShortRequests, useShorts, useShortsAvailability } from './shorts.queries.ts';
import { feedSlides } from './slides.ts';
import type { ShortsFeedSlide } from './slides.ts';

const SLIDES_LEFT_BEFORE_LOADING = 3;

type ShortsScreenProps = Readonly<{
  project: ProjectId | undefined;
  renderEvidence: RenderEvidence;
  /** The action that makes shorts, offered while there are none. */
  create: ReactNode;
}>;

/** The feed, or what stands in for it while there is nothing to watch. */
export function ShortsScreen({ project, renderEvidence, create }: ShortsScreenProps) {
  const { t } = useI18n();
  const shorts = useShorts(project);
  const requests = useShortRequests(project);
  const availability = useShortsAvailability();
  const items = shorts.data?.pages.flatMap((page) => page.items);

  if (items === undefined)
    return shorts.isError ? (
      <ErrorState
        title={t('ShortsLoadError')}
        action={<RetryButton label={t('Retry')} onClick={() => void shorts.refetch()} />}
      />
    ) : (
      <Loading label={t('Shorts')} />
    );

  if (items.length + requests.length > 0)
    return (
      <Feed
        slides={feedSlides(requests, items)}
        renderEvidence={renderEvidence}
        loadMore={() => {
          if (shorts.hasNextPage && !shorts.isFetchingNextPage) void shorts.fetchNextPage();
        }}
      />
    );

  if (availability.data?.available === false)
    return (
      <StateMessage
        placement="page"
        tone="info"
        art="cards"
        title={t('ShortsUnavailableTitle')}
        body={t('ShortsUnavailableBody')}
      />
    );

  return (
    <StateMessage
      placement="page"
      tone="empty"
      art="cards"
      title={t('ShortsEmptyTitle')}
      body={t('ShortsEmptyBody')}
      actions={create}
    />
  );
}

type FeedProps = {
  slides: readonly ShortsFeedSlide[];
  renderEvidence: RenderEvidence;
  loadMore: () => void;
};

function Feed({ slides, renderEvidence, loadMore }: FeedProps) {
  const { t } = useI18n();
  const [chosen, setChosen] = useState<string>();
  const [muted, setMuted] = useState(false);
  const position = Math.max(
    0,
    slides.findIndex((slide) => slide.id === chosen)
  );
  const nearEnd = position >= slides.length - SLIDES_LEFT_BEFORE_LOADING;

  useEffect(() => {
    if (nearEnd) loadMore();
  }, [nearEnd, loadMore]);

  const viewOf = (index: number): StageView => ({
    distance: index - position,
    muted,
    onMutedChange: setMuted
  });

  return (
    <ShortsFeed
      label={t('Shorts')}
      active={slides[position]?.id}
      onActiveChange={setChosen}
      labels={{ previous: t('ShortsPrevious'), next: t('ShortsNext') }}
      slides={slides.map((slide, index): ShortsSlide => ({
        id: slide.id,
        label: slideLabel(slide, t),
        stage: <SlideStage slide={slide} view={viewOf(index)} />,
        details:
          slide.kind === 'request' ? undefined : (
            <ShortSummary short={slide.short} renderEvidence={renderEvidence} />
          )
      }))}
    />
  );
}

function slideLabel(slide: ShortsFeedSlide, t: ReturnType<typeof useI18n>['t']) {
  switch (slide.kind) {
    case 'request':
      return slide.request.topic;
    case 'question':
      return t('ShortsQuestion');
    case 'short':
      return slide.short.title;
  }
}
