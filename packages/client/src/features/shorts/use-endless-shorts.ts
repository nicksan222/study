import type { ProjectId, ShortId } from '@study/server/api';
import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from 'react';

import { useI18n } from '#client/lib/i18n.tsx';

import { useMoreShorts, useShortsAvailability } from './shorts.queries.ts';
import type { StopReason } from './slides.ts';

/** More shorts are asked for once no more than this many follow the one on screen. */
export const SHORTS_LEFT_BEFORE_ASKING = 3;

/** Asks for shorts to follow the last one there is, and remembers when that led nowhere. */
export function useShortsAfter(project: ProjectId | undefined, last: ShortId | undefined) {
  const { t } = useI18n();
  const more = useMoreShorts();
  const [stop, setStop] = useState<Readonly<{ last: ShortId; reason: StopReason }>>();

  return {
    pending: more.isPending,
    /** Holds until there are new shorts, also while asking again, so its slide stays. */
    stopped: stop?.last === last ? stop?.reason : undefined,
    ask: () => {
      if (project === undefined || last === undefined || more.isPending) return;

      more.mutate(
        { projectId: project, topic: t('ShortsMoreTopic') },
        {
          onSuccess: ({ outcome }) =>
            setStop(outcome === 'nothing_to_read' ? { last, reason: outcome } : undefined),
          onError: () => setStop({ last, reason: 'error' })
        }
      );
    }
  };
}

type EndlessShorts = Readonly<{
  more: ReturnType<typeof useShortsAfter>;
  last: ShortId | undefined;
  /** The slide on screen, and how many shorts follow it. */
  shown: string | undefined;
  ahead: number;
  /** While shorts are being written, or could not be and wait for a decision. */
  waiting: boolean;
}>;

/**
 * Keeps the feed going while it is watched: asks for more shorts shortly before the last one.
 *
 * It never asks twice from the same slide, nor after an answer that nothing more can come of
 * until there are new shorts. A request that was stopped or discarded is not made again until the
 * student moves on in the feed.
 */
export function useEndlessShorts({ more, last, shown, ahead, waiting }: EndlessShorts) {
  const availability = useShortsAvailability();
  const visible = useSyncExternalStore(watchVisibility, () => !document.hidden);
  /** Where shorts were last asked for. Without a slide, a request is or was open there. */
  const asked =
    useRef<Readonly<{ last: ShortId | undefined; shown: string | undefined }>>(undefined);
  const wanted =
    last !== undefined &&
    ahead <= SHORTS_LEFT_BEFORE_ASKING &&
    visible &&
    availability.data?.available === true;
  const answerable = !more.pending && !more.stopped;

  const consider = useEffectEvent(() => {
    const before = asked.current?.last === last ? asked.current : undefined;

    if (waiting) asked.current = { last, shown: undefined };
    else if (before && before.shown === undefined) asked.current = { last, shown };
    else if (wanted && answerable && before?.shown !== shown) {
      asked.current = { last, shown };
      more.ask();
    }
  });

  useEffect(() => consider(), [wanted, waiting, last, shown]);
}

function watchVisibility(changed: () => void) {
  document.addEventListener('visibilitychange', changed);

  return () => document.removeEventListener('visibilitychange', changed);
}
