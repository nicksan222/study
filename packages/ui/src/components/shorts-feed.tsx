import { MoveDownIcon, MoveUpIcon } from '@study/icons';
import { useEffect, useEffectEvent, useRef } from 'react';
import type { ComponentProps, KeyboardEvent, ReactNode } from 'react';

import { IconButton } from './icon-button.tsx';

export type ShortsSlide = Readonly<{
  id: string;
  label: string;
  /** The tall frame in the middle: a video, a question or a notice. */
  stage: ReactNode;
  /** What stands beside the frame, or under it on a narrow screen. */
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

  useSlideInView(feed, slides, onActiveChange);
  const position = slides.findIndex((slide) => slide.id === active);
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
          <article
            key={slide.id}
            className="ui-shorts-slide"
            data-slide={slide.id}
            aria-label={slide.label}
            aria-posinset={index + 1}
            aria-setsize={slides.length}
          >
            <div className="ui-shorts-stage" inert={index !== position}>
              {slide.stage}
            </div>
            <div className="ui-shorts-details" inert={index !== position}>
              {slide.details}
            </div>
          </article>
        ))}
      </FeedRegion>
    </div>
  );
}

function FeedRegion(props: ComponentProps<'div'>) {
  // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- The feed must scroll by keyboard.
  return <div {...props} role="feed" tabIndex={0} className="ui-shorts-feed" />;
}

function togglePlayback(slide: Element | null | undefined) {
  slide?.querySelector<HTMLButtonElement>('.ui-short-toggle')?.click();
}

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
  const order = slides.map((slide) => slide.id).join(' ');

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
