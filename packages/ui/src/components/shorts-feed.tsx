import { MoveDownIcon, MoveUpIcon } from '@study/icons';
import { memo, useEffect, useEffectEvent, useLayoutEffect, useRef } from 'react';
import type { ComponentProps, KeyboardEvent, ReactNode } from 'react';

import { IconButton } from './icon-button.tsx';

export type ShortsSlide = Readonly<{
  id: string;
  label: string;
  /** The tall frame in the middle: a video, a question or a notice. Left out while far away. */
  stage?: ReactNode;
  /** What stands beside the frame, under it on a narrow screen, or over it on a phone. */
  details?: ReactNode;
}>;

type ShortsFeedProps = Readonly<{
  label: string;
  slides: readonly ShortsSlide[];
  /** The slide that fills the feed. */
  active: string | undefined;
  onActiveChange: (id: string) => void;
  labels: Readonly<{ previous: string; next: string }>;
}>;

/**
 * One slide fills the feed at a time, and scrolling settles on the nearest. Only the controls of
 * that slide can be reached.
 */
export function ShortsFeed({ label, slides, active, onActiveChange, labels }: ShortsFeedProps) {
  const feed = useRef<HTMLDivElement>(null);

  const position = slides.findIndex((slide) => slide.id === active);

  useActiveKeptInView(feed, slides, position);
  useSlideInView(feed, slides, onActiveChange);
  const show = (index: number) =>
    feed.current?.children.item(index)?.scrollIntoView({ block: 'start' });

  const handleKey = (event: KeyboardEvent<HTMLDivElement>) => {
    // A control inside a slide keeps its own keys.
    if (event.target !== event.currentTarget) return;

    if (event.key === 'ArrowDown') show(Math.min(position + 1, slides.length - 1));
    else if (event.key === 'ArrowUp') show(Math.max(position - 1, 0));
    else if (event.key === ' ') togglePlayback(feed.current?.children.item(position));
    else return;

    event.preventDefault();
  };

  return (
    <div className="ui-shorts">
      <div className="ui-shorts-steps">
        <IconButton
          label={labels.previous}
          size="icon"
          variant="outline"
          disabled={position <= 0}
          onClick={() => show(position - 1)}
        >
          <MoveUpIcon />
        </IconButton>
        <IconButton
          label={labels.next}
          size="icon"
          variant="outline"
          disabled={position >= slides.length - 1}
          onClick={() => show(position + 1)}
        >
          <MoveDownIcon />
        </IconButton>
      </div>
      <FeedRegion ref={feed} aria-label={label} onKeyDown={handleKey}>
        {slides.map((slide, index) => (
          <FeedSlide
            key={slide.id}
            {...slide}
            place={index + 1}
            count={slides.length}
            shown={index === position}
          />
        ))}
      </FeedRegion>
    </div>
  );
}

/** Slides far from the one on screen keep their props, so a long feed skips them as it moves. */
const FeedSlide = memo(function FeedSlide({
  id,
  label,
  stage,
  details,
  place,
  count,
  shown
}: ShortsSlide & Readonly<{ place: number; count: number; shown: boolean }>) {
  return (
    <article
      className="ui-shorts-slide"
      data-slide={id}
      aria-label={label}
      aria-posinset={place}
      aria-setsize={count}
    >
      <div className="ui-shorts-stage" inert={!shown}>
        {stage}
      </div>
      <div className="ui-shorts-details" inert={!shown}>
        {details}
      </div>
    </article>
  );
});

function FeedRegion(props: ComponentProps<'div'>) {
  // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- The feed must scroll by keyboard.
  return <div {...props} role="feed" tabIndex={0} className="ui-shorts-feed" />;
}

function togglePlayback(slide: Element | null | undefined) {
  slide?.querySelector<HTMLButtonElement>('.ui-short-toggle')?.click();
}

/**
 * Holds the feed on its slide when others come or go before it, or when it opens on a later one.
 * Someone who scrolled there is on it already.
 */
function useActiveKeptInView(
  feed: Readonly<{ current: HTMLDivElement | null }>,
  slides: readonly ShortsSlide[],
  position: number
) {
  const order = orderOf(slides);
  const active = slides[position]?.id;
  const last = useRef({ order: '', active: slides[0]?.id, position: 0 });

  useLayoutEffect(() => {
    const before = last.current;

    last.current = { order, active, position };

    if (before.order === order) return;

    if (before.active !== active || before.position !== position)
      feed.current?.children
        .item(position)
        ?.scrollIntoView({ block: 'start', behavior: 'instant' });
  }, [feed, order, active, position]);
}

const orderOf = (slides: readonly ShortsSlide[]) => slides.map((slide) => slide.id).join(' ');

function useSlideInView(
  feed: Readonly<{ current: HTMLDivElement | null }>,
  slides: readonly ShortsSlide[],
  onActiveChange: (id: string) => void
) {
  const settle = useEffectEvent((entries: readonly IntersectionObserverEntry[]) => {
    // A scroll past several slides reports them together, in the order they came.
    const shown = entries.findLast((entry) => entry.isIntersecting)?.target;

    if (shown instanceof HTMLElement && shown.dataset['slide']) {
      onActiveChange(shown.dataset['slide']);
    }
  });
  const order = orderOf(slides);

  useEffect(() => {
    if (feed.current === null) return;

    const observer = new IntersectionObserver((entries) => settle(entries), {
      root: feed.current,
      threshold: 0.6
    });

    for (const slide of feed.current.children) observer.observe(slide);

    return () => observer.disconnect();
  }, [feed, order]);
}
