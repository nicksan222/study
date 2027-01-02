import type { ProjectId } from '@study/server/api';
import { ShortsFeed } from '@study/ui';
import type { ShortsSlide } from '@study/ui';
import { useEffect, useEffectEvent, useRef, useState } from 'react';

import { useI18n } from '#client/lib/i18n.tsx';

import { AboutShort, DeleteShort, ShortSummary } from './short-about.tsx';
import type { OpenShortDialog, RenderEvidence, ShortDialog } from './short-about.tsx';
import type { StageView } from './short-stage.tsx';
import { playedShort, shortOf, slideKindOf } from './slide-kinds.tsx';
import { shortSlideId } from './slides.ts';
import type { ShortsFeedSlide } from './slides.ts';
import {
  SHORTS_LEFT_BEFORE_ASKING,
  useEndlessShorts,
  useShortsAfter
} from './use-endless-shorts.ts';
import type { PagedShorts, useFeedShorts } from './use-feed-shorts.ts';
import { useSettledPosition, useShownSlide } from './use-shown-slide.ts';
import { useWatchedShorts } from './use-watched-shorts.ts';

const SLIDES_LEFT_BEFORE_LOADING = 3;

/** Asking for more needs to know the last short there is, so the later ones are read before that. */
const SHORTS_LEFT_BEFORE_LOADING = SHORTS_LEFT_BEFORE_ASKING + 2;

/** Shorts further than this from the one on screen are left out of the page. */
const SHORTS_MOUNTED_AROUND = 2;

type ReelProps = Readonly<{
  project: ProjectId | undefined;
  feed: ReturnType<typeof useFeedShorts>;
  renderEvidence: RenderEvidence;
  covered: boolean;
}>;

/** One slide after another, oldest to newest, going on for as long as someone watches. */
export function Reel({ project, feed, renderEvidence, covered }: ReelProps) {
  const { t } = useI18n();
  const [muted, setMuted] = useState(false);
  const more = useShortsAfter({ project, last: feed.last, waiting: feed.waiting });
  const slides: readonly ShortsFeedSlide[] = more.stopped
    ? [...feed.slides, { kind: 'stopped', id: 'stopped', stop: more.stopped, retry: more.ask }]
    : feed.slides;
  const opensOn = feed.opensOn === undefined ? undefined : shortSlideId({ id: feed.opensOn });
  const { position, show } = useShownSlide(slides, opensOn);
  const shown = slides[position];
  const settled = useSettledPosition(slides, position);
  const rested = settled === position ? shown : undefined;
  const markSeen = useWatchedShorts(rested && playedShort(rested));
  const dialogs = useShortDialogs(shown);
  const ahead = slides.slice(position + 1).filter(playedShort).length;

  useLoadingNear(feed.earlier, position <= SLIDES_LEFT_BEFORE_LOADING, slides.length);
  useLoadingNear(feed.later, ahead <= SHORTS_LEFT_BEFORE_LOADING, slides.length);
  useEndlessShorts({
    more,
    last: feed.last,
    shown: shown?.id,
    ahead,
    waiting: feed.waiting
  });

  const viewOf = (index: number): StageView => ({
    active: index === position,
    loaded: index === settled || index === settled + 1,
    paused: covered || dialogs.covering,
    muted,
    onMutedChange: setMuted,
    onSeen: markSeen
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
          const kind = slideKindOf(slide);
          const label = kind.label(slide, t);
          const short = shortOf(slide);
          const near = Math.abs(index - position) <= SHORTS_MOUNTED_AROUND;

          if (kind.unmountedFarAway && !near) return { id, label };

          return {
            id,
            label,
            stage: kind.stage(slide, viewOf(index)),
            details: near && short && <ShortSummary short={short} openDialog={dialogs.open} />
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
    short: shown && shortOf(shown),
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

/** Loads the next page before its edge of the feed is reached. One that failed waits for its retry. */
function useLoadingNear(shorts: PagedShorts, near: boolean, slideCount: number) {
  const wanted = near && shorts.hasNextPage && !shorts.isFetchNextPageError;
  const load = useEffectEvent(() => {
    if (!shorts.isFetchingNextPage) void shorts.fetchNextPage();
  });

  useEffect(() => {
    if (wanted) load();
  }, [wanted, slideCount]);
}
