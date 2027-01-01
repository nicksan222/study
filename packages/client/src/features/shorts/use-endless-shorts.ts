import type { ProjectId, ShortId } from '@study/server/api';
import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from 'react';

import { useAiReadiness } from '#client/lib/ai-readiness.ts';
import type { AiReadiness } from '#client/lib/ai-readiness.ts';
import { toStudyError } from '#client/lib/api/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';
import { useHeld } from '#client/lib/use-held.ts';

import { useMoreShorts, useShortsAvailability } from './shorts.queries.ts';
import type { FeedStop } from './slides.ts';

/** What is left of a stop for want of a provider once there is one, until the feed goes on. */
const reconnecting: FeedStop = { reason: 'not_ready', readiness: 'checking' };

/** More shorts are asked for once no more than this many follow the one on screen. */
export const SHORTS_LEFT_BEFORE_ASKING = 3;

type ShortsPlace = Readonly<{
  project: ProjectId | undefined;
  last: ShortId | undefined;
  /** While shorts are being written, or could not be and wait for a decision. */
  waiting: boolean;
}>;

/**
 * Asks for shorts to follow the last one there is, and remembers when that led nowhere. Without an
 * AI provider there is nothing to ask, which ends the feed until one is connected.
 */
export function useShortsAfter({ project, last, waiting }: ShortsPlace) {
  const { t } = useI18n();
  const more = useMoreShorts();
  const readiness = useAiReadiness('medium');
  const wanted = useShortsAvailability().data?.available === true && project !== undefined;
  const { stopped, remember } = useFeedStop({
    needed: wanted && !waiting ? last : undefined,
    waiting,
    readiness
  });

  return {
    ready: wanted && readiness === 'ready',
    pending: more.isPending,
    /**
     * Holds until more shorts are being written or are there, also while asking again and once the
     * provider is back, so its slide stays and the student on it is not moved.
     */
    stopped,
    ask: () => {
      if (project === undefined || last === undefined || more.isPending) return;

      more.mutate(
        { projectId: project, topic: t('ShortsMoreTopic') },
        {
          onSuccess: ({ outcome }) => {
            if (outcome === 'nothing_to_read') remember(last, { reason: outcome });
          },
          onError: (error) => remember(last, { reason: 'error', kind: toStudyError(error).kind })
        }
      );
    }
  };
}

/** Why no shorts follow the one they are `needed` after: no provider, or what the last ask led to. */
function useFeedStop({
  needed,
  waiting,
  readiness
}: {
  needed: ShortId | undefined;
  waiting: boolean;
  readiness: AiReadiness;
}) {
  const paused = useProviderStop(readiness);
  const { remembered, remember } = useRememberedStop(needed, waiting);

  if (needed === undefined) return { stopped: undefined, remember };

  if (paused && !remembered) remember(needed, reconnecting);

  return { stopped: paused ?? remembered, remember };
}

/** Keeps a stop with the short it came after, until more shorts are being written. */
function useRememberedStop(needed: ShortId | undefined, waiting: boolean) {
  const [held, setHeld] = useState<Readonly<{ last: ShortId; stop: FeedStop }>>();

  if (waiting && held) setHeld(undefined);

  return {
    remembered: held?.last === needed ? held?.stop : undefined,
    remember: (last: ShortId, stop: FeedStop) => setHeld({ last, stop })
  };
}

/**
 * Ends a feed without a provider to ask. A first check still under way does not, and checking
 * again keeps what was known before, so its slide stays.
 */
function useProviderStop(readiness: AiReadiness): FeedStop | undefined {
  const known = useHeld(readiness, readiness === 'checking');

  return readiness !== 'ready' && (known === 'setup' || known === 'unavailable')
    ? { reason: 'not_ready', readiness }
    : undefined;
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
  const visible = useSyncExternalStore(watchVisibility, () => !document.hidden);
  /** Where shorts were last asked for. Without a slide, a request is or was open there. */
  const asked =
    useRef<Readonly<{ last: ShortId | undefined; shown: string | undefined }>>(undefined);
  const wanted = last !== undefined && ahead <= SHORTS_LEFT_BEFORE_ASKING && visible && more.ready;
  const answerable = !more.pending && (!more.stopped || more.stopped.reason === 'not_ready');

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
