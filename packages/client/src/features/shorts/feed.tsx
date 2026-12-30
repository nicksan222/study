import type { ProjectId } from '@study/server/api';
import { ErrorState, Loading, RetryButton, ShortsFeed, StateMessage } from '@study/ui';
import type { ShortsSlide } from '@study/ui';
import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { useI18n } from '#client/lib/i18n.tsx';

import { AboutShort, DeleteShort, ShortSummary } from './short-about.tsx';
import type { OpenShortDialog, RenderEvidence, ShortDialog } from './short-about.tsx';
import { SlideStage } from './short-stage.tsx';
import type { StageView } from './short-stage.tsx';
import { useShortRequests, useShorts, useShortsAvailability } from './shorts.queries.ts';
import { feedSlides } from './slides.ts';
import type { ShortsFeedSlide } from './slides.ts';

const SLIDES_LEFT_BEFORE_LOADING = 3;

/** Shorts further than this from the one on screen are left out of the page. */
const SHORTS_MOUNTED_AROUND = 2;

/** How long a slide stays on screen before its video is worth loading. */
const SETTLE_MS = 250;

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
  const slides = useMemo(
    () => feedSlides(requests.data ?? [], shorts.data?.pages.flatMap((page) => page.items) ?? []),
    [requests.data, shorts.data]
  );
  const emptyTitle = useFocusOnceEmptied(slides.length > 0);

  if (needed.data === undefined)
    return needed.isError ? (
      <LoadError retry={() => void needed.refetch()} />
    ) : (
      <Loading label={t('Shorts')} />
    );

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
        titleRef={emptyTitle}
      />
    );

  return (
    <StateMessage
      placement="page"
      tone="empty"
      art="cards"
      title={t('ShortsEmptyTitle')}
      body={t('ShortsEmptyBody')}
      titleRef={emptyTitle}
      actions={create}
    />
  );
}

/** Gives the title of the empty state the focus that was lost with the last slide. */
function useFocusOnceEmptied(watching: boolean) {
  const title = useRef<HTMLHeadingElement>(null);
  const watched = useRef(false);

  useLayoutEffect(() => {
    if (watched.current && !watching && document.activeElement === document.body)
      title.current?.focus({ preventScroll: true });

    watched.current = watching;
  }, [watching]);

  return title;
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
  const slides = older.isFetchNextPageError
    ? [...loaded, unloadedSlide(() => void older.fetchNextPage())]
    : loaded;
  const { position, show } = useShownSlide(slides);
  const shown = slides[position];
  const settled = useSettledPosition(slides, position);
  const dialogs = useShortDialogs(shown);

  useOlderShorts(older, slides.length - position <= SLIDES_LEFT_BEFORE_LOADING, slides.length);

  const viewOf = (index: number): StageView => ({
    distance: index - position,
    loaded: index === settled || index === settled + 1,
    paused: covered || dialogs.covering,
    muted,
    onMutedChange: setMuted
  });

  return (
    <>
      <ShortsFeed
        label={t('Shorts')}
        active={shown?.id}
        onActiveChange={show}
        labels={{ previous: t('ShortsPrevious'), next: t('ShortsNext') }}
        slides={slides.map((slide, index): ShortsSlide => {
          const { id } = slide;
          const label = slideLabel(slide, t);
          const near = Math.abs(index - position) <= SHORTS_MOUNTED_AROUND;

          if (slide.kind === 'short' && !near) return { id, label };

          return {
            id,
            label,
            stage: <SlideStage slide={slide} view={viewOf(index)} />,
            details: near && 'short' in slide && (
              <ShortSummary short={slide.short} openDialog={dialogs.open} />
            )
          };
        })}
      />
      {dialogs.short && (
        <>
          <AboutShort {...dialogs.about} short={dialogs.short} renderEvidence={renderEvidence} />
          <DeleteShort {...dialogs.delete} short={dialogs.short} onDeleted={dialogs.closeDeleted} />
        </>
      )}
    </>
  );
}

/**
 * The dialogs about the short on screen. The whole feed shares them, and they close by themselves
 * when that short goes.
 */
function useShortDialogs(shown: ShortsFeedSlide | undefined) {
  const [asked, setAsked] = useState<{ dialog: ShortDialog | 'deleted'; slide: string }>();
  const focusAfter = useRef<{ opener: HTMLElement; feed: HTMLElement | null }>(null);
  const current = asked?.slide === shown?.id ? asked?.dialog : undefined;

  const open: OpenShortDialog = (dialog, from) => {
    focusAfter.current = { opener: from, feed: from.closest<HTMLElement>('[role=feed]') };
    setAsked(shown && { dialog, slide: shown.id });
  };
  const shared = {
    close: () => setAsked(undefined),
    /** The opener goes with its short, which leaves the feed itself. */
    finalFocus: () => {
      const { opener, feed } = focusAfter.current ?? { opener: null, feed: null };

      return opener?.isConnected ? opener : feed;
    }
  };

  return {
    short: shown && 'short' in shown ? shown.short : undefined,
    covering: current !== undefined,
    open,
    about: { ...shared, open: current === 'about' },
    delete: { ...shared, open: current === 'delete' },
    /** A deleted short stays covered, or it would play while it leaves. */
    closeDeleted: () => {
      if (focusAfter.current?.feed) focusAfter.current.opener = focusAfter.current.feed;

      setAsked((last) => last && { ...last, dialog: 'deleted' });
    }
  };
}

/**
 * Where scrolling last came to rest. The slides passed on the way there never load their video,
 * and the slide it rested on is followed by id, so its neighbour keeps the one it has.
 */
function useSettledPosition(slides: readonly ShortsFeedSlide[], position: number) {
  const shown = slides[position]?.id;
  const [settled, setSettled] = useState(shown);

  useEffect(() => {
    if (settled === shown) return;

    const timer = setTimeout(() => setSettled(shown), SETTLE_MS);

    return () => clearTimeout(timer);
  }, [settled, shown]);

  const found = slides.findIndex((slide) => slide.id === settled);

  return found === -1 ? position : found;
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
