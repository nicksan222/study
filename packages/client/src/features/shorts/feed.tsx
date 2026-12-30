import type { ProjectId } from '@study/server/api';
import { ErrorState, Loading, RetryButton, ShortsFeed, StateMessage } from '@study/ui';
import type { ShortsSlide } from '@study/ui';
import { useEffect, useEffectEvent, useState } from 'react';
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
  /** While something outside the feed covers it. */
  covered: boolean;
}>;

/** The feed, or what stands in for it while there is nothing to watch. */
export function ShortsScreen({ project, renderEvidence, create, covered }: ShortsScreenProps) {
  const { t } = useI18n();
  const shorts = useShorts(project);
  const requests = useShortRequests(project);
  const availability = useShortsAvailability();
  const needed = nothingMade(shorts.data) ? requests : shorts;

  if (needed.data === undefined)
    return needed.isError ? (
      <LoadError retry={() => void needed.refetch()} />
    ) : (
      <Loading label={t('Shorts')} />
    );

  const items = shorts.data?.pages.flatMap((page) => page.items) ?? [];
  const slides = feedSlides(requests.data ?? [], items);

  if (slides.length > 0)
    return (
      <Feed slides={slides} renderEvidence={renderEvidence} older={shorts} covered={covered} />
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

/** Finished shorts can be watched whatever became of the requests; without any, those matter. */
const nothingMade = (shorts: ReturnType<typeof useShorts>['data']) =>
  shorts?.pages[0]?.items.length === 0;

function LoadError({ retry }: { retry: () => void }) {
  const { t } = useI18n();

  return (
    <ErrorState
      title={t('ShortsLoadError')}
      action={<RetryButton label={t('Retry')} onClick={retry} />}
    />
  );
}

type FeedProps = Readonly<{
  slides: readonly ShortsFeedSlide[];
  renderEvidence: RenderEvidence;
  older: OlderShorts;
  covered: boolean;
}>;

type OlderShorts = Pick<
  ReturnType<typeof useShorts>,
  'hasNextPage' | 'isFetchingNextPage' | 'isFetchNextPageError' | 'fetchNextPage'
>;

function Feed({ slides: loaded, renderEvidence, older, covered }: FeedProps) {
  const { t } = useI18n();
  const [muted, setMuted] = useState(false);
  const [coveredSlide, setCoveredSlide] = useState<string>();
  const slides = older.isFetchNextPageError
    ? [...loaded, unloadedSlide(() => void older.fetchNextPage())]
    : loaded;
  const { position, show } = useShownSlide(slides);

  useOlderShorts(older, slides.length - position <= SLIDES_LEFT_BEFORE_LOADING, slides.length);

  const viewOf = (index: number): StageView => ({
    distance: index - position,
    paused: covered || coveredSlide === slides[position]?.id,
    muted,
    onMutedChange: setMuted
  });

  return (
    <ShortsFeed
      label={t('Shorts')}
      active={slides[position]?.id}
      onActiveChange={show}
      labels={{ previous: t('ShortsPrevious'), next: t('ShortsNext') }}
      slides={slides.map((slide, index): ShortsSlide => ({
        id: slide.id,
        label: slideLabel(slide, t),
        stage: <SlideStage slide={slide} view={viewOf(index)} />,
        details:
          'short' in slide ? (
            <ShortSummary
              short={slide.short}
              renderEvidence={renderEvidence}
              onCoveredChange={(open) => setCoveredSlide(open ? slide.id : undefined)}
            />
          ) : undefined
      }))}
    />
  );
}

/**
 * The slide on screen, followed by id as others come and go around it. When it goes itself, the
 * one that took its place is shown.
 */
function useShownSlide(slides: readonly ShortsFeedSlide[]) {
  const [shown, setShown] = useState({ id: slides[0]?.id, position: 0 });
  const found = slides.findIndex((slide) => slide.id === shown.id);
  const position = found === -1 ? Math.min(shown.position, slides.length - 1) : found;
  const id = slides[position]?.id;

  if (id !== shown.id || position !== shown.position) setShown({ id, position });

  return {
    position,
    show: (next: string) =>
      setShown({ id: next, position: slides.findIndex((slide) => slide.id === next) })
  };
}

/** Loads older shorts before the last slide is reached. A page that failed waits for its retry. */
function useOlderShorts(older: OlderShorts, nearEnd: boolean, slideCount: number) {
  const wanted = nearEnd && older.hasNextPage && !older.isFetchNextPageError;
  const load = useEffectEvent(() => {
    if (!older.isFetchingNextPage) void older.fetchNextPage();
  });

  useEffect(() => {
    if (wanted) load();
  }, [wanted, slideCount]);
}

const unloadedSlide = (retry: () => void): ShortsFeedSlide => ({
  kind: 'unloaded',
  id: 'unloaded',
  retry
});

function slideLabel(slide: ShortsFeedSlide, t: ReturnType<typeof useI18n>['t']) {
  switch (slide.kind) {
    case 'request':
      return slide.request.topic;
    case 'question':
      return t('ShortsQuestion');
    case 'short':
      return slide.short.title;
    case 'unloaded':
      return t('ShortsOlderError');
  }
}
