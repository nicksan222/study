import type { ErrorKind, Short, ShortQuestion, ShortRequest } from '@study/server/api';

import type { AiReadiness } from '#client/lib/ai-readiness.ts';

/** Shorts are counted by their ids, which rise by one with each short made. */
const SHORTS_PER_QUESTION = 3n;

export type ShortsFeedSlide =
  | Readonly<{ kind: 'request'; id: string; request: ShortRequest }>
  | Readonly<{ kind: 'short'; id: string; short: Short }>
  | Readonly<{ kind: 'question'; id: string; short: Short; question: ShortQuestion }>
  /** Stands in for shorts that could not be loaded, before or after the ones that were. */
  | Readonly<{ kind: 'unloaded'; id: `unloaded-${'earlier' | 'later'}`; retry: () => void }>
  /** Ends a feed that cannot go on by itself. */
  | Readonly<{ kind: 'stopped'; id: 'stopped'; stop: FeedStop; retry: () => void }>;

/**
 * Why no more shorts are asked for: the subject has no text, the asking itself failed, or there is
 * no AI provider to ask.
 */
export type FeedStop =
  | Readonly<{ reason: 'nothing_to_read' }>
  | Readonly<{ reason: 'error'; kind: ErrorKind }>
  | Readonly<{ reason: 'not_ready'; readiness: Exclude<AiReadiness, 'ready'> }>;

export const shortSlideId = (short: Pick<Short, 'id'>) => `short-${short.id}`;

export const requestSlideId = (request: Pick<ShortRequest, 'id'>) => `request-${request.id}`;

/**
 * The shorts in the order they play; every few of them, a question asks about one just watched.
 *
 * A question's place depends only on the ids around it, never on how many slides precede it, so
 * shorts loaded or made later leave the slides already in the feed where they are.
 */
export function shortSlides(playOrder: readonly Short[]): ShortsFeedSlide[] {
  const watchedByGroup = new Map<bigint, Short[]>();

  return playOrder.flatMap((short): ShortsFeedSlide[] => {
    const group = (short.id - 1n) / SHORTS_PER_QUESTION;
    const watched = [...(watchedByGroup.get(group) ?? []), short];

    watchedByGroup.set(group, watched);

    return [
      { kind: 'short', id: shortSlideId(short), short },
      ...(watched.length === Number(SHORTS_PER_QUESTION) ? questionAbout(watched) : [])
    ];
  });
}

/** Work in progress stands at the end, where its shorts are going to be. */
export function requestSlides(
  requests: readonly ShortRequest[],
  shorts: readonly Short[]
): ShortsFeedSlide[] {
  const arrived = new Set(shorts.map((short) => short.requestId));

  return requests
    .filter((request) => !arrived.has(request.id))
    .toSorted((one, other) => Number(one.createdAt - other.createdAt))
    .map((request) => ({ kind: 'request', id: requestSlideId(request), request }));
}

/** The first one watched has had the longest to be forgotten. Its video must exist to be watched. */
function questionAbout(watched: readonly Short[]): ShortsFeedSlide[] {
  const short = watched.find(({ question }) => question !== null);

  if (!short?.question || short.durationMs === null) return [];

  return [{ kind: 'question', id: `question-${short.id}`, short, question: short.question }];
}

/**
 * A page of the newest first list, turned into the order the shorts play: requests oldest first,
 * each with its parts in order.
 */
export function playOrderOf(newestFirst: readonly Short[]): Short[] {
  const requests: Short[][] = [];

  for (const short of newestFirst) {
    const current = requests.at(-1);

    if (current?.[0]?.requestId === short.requestId) current.push(short);
    else requests.push([short]);
  }

  return requests.toReversed().flat();
}
