import { useEffect, useState } from 'react';

import { playedShort } from './slide-kinds.tsx';
import { requestSlideId } from './slides.ts';
import type { ShortsFeedSlide } from './slides.ts';

/** How long a slide stays on screen before its video is worth loading. */
const SETTLE_MS = 250;

/**
 * The slide on screen, followed by id as others come and go around it. A request that became
 * shorts gives its place to the first of them; when any other slide goes, the one that took its
 * place is shown.
 */
export function useShownSlide(slides: readonly ShortsFeedSlide[], opensOn: string | undefined) {
  const [shown, setShown] = useState({ id: opensOn ?? slides[0]?.id, position: 0 });
  const position = positionOf(slides, shown);
  const id = slides[position]?.id;

  if (id !== shown.id || position !== shown.position) setShown({ id, position });

  return {
    position,
    show: (next: string) =>
      setShown({ id: next, position: slides.findIndex((slide) => slide.id === next) })
  };
}

function positionOf(
  slides: readonly ShortsFeedSlide[],
  shown: Readonly<{ id: string | undefined; position: number }>
) {
  const same = slides.findIndex((slide) => slide.id === shown.id);

  if (same !== -1) return same;

  const arrived = slides.findIndex((slide) => {
    const short = playedShort(slide);

    return short !== undefined && requestSlideId({ id: short.requestId }) === shown.id;
  });

  return arrived === -1 ? Math.min(shown.position, slides.length - 1) : arrived;
}

/**
 * Where scrolling last came to rest. The slides passed on the way there never load their video,
 * and the slide it rested on is followed by id, so its neighbour keeps the one it has.
 */
export function useSettledPosition(slides: readonly ShortsFeedSlide[], position: number) {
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
