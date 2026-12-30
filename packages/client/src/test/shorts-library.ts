import type { Short, ShortId, ShortRequest } from '@study/server/api';

import type { rpcHandlersTransport } from '#client/lib/api/testing.tsx';

/** What a request turns into: numbered shorts, each saying its number in its title and question. */
export const shortFixture = (id: number, change: Partial<Short> = {}): Short => ({
  id: BigInt(id) as ShortId,
  requestId: 'request-1',
  topic: 'The Moon',
  title: `Tides ${id}`,
  inputs: [],
  style: 'storybook',
  language: 'english',
  part: 1,
  parts: 1,
  leftOut: 0,
  status: 'ready',
  errorKind: null,
  transcript: 'The Moon pulls the sea.',
  question: { question: `What pulls tide ${id}?`, options: ['The Moon', 'The wind'], answer: 1 },
  durationMs: 24_000,
  bytes: 2_000_000,
  voiced: false,
  watched: false,
  createdAt: 1n,
  ...change
});

/** Shorts of one request each, so they play in the order of their numbers. */
export const singleShorts = (first: number, last: number, change: Partial<Short> = {}) =>
  Array.from({ length: last - first + 1 }, (_, index) =>
    shortFixture(first + index, { requestId: `request-${first + index}`, ...change })
  );

export const requestFixture = (change: Partial<ShortRequest> = {}): ShortRequest => ({
  id: 'request-1',
  topic: 'The Moon',
  inputs: [],
  style: 'storybook',
  status: 'failed',
  errorKind: 'rate_limited',
  createdAt: 1n,
  ...change
});

/** Answers the reads of the feed as the server does, from the shorts it is given in play order. */
export function shortsLibrary(initial: readonly Short[]) {
  let playOrder = initial;

  const handlers = {
    'shorts.list': ({ limit, order = 'newest', before, after, requestId }) => {
      const wanted = playOrder.filter(
        (short) => requestId === undefined || short.requestId === requestId
      );
      const matching =
        order === 'oldest'
          ? wanted.slice(wanted.findIndex((short) => short.id === after) + 1)
          : wanted
              .filter(({ id }) => before === undefined || id < before)
              .toSorted((one, other) => Number(other.id - one.id));
      const items = matching.slice(0, limit);

      return { items, next: matching.length > limit ? (items.at(-1)?.id ?? null) : null };
    },
    'shorts.get': ({ id }) => playOrder.find((short) => short.id === id)!,
    'shorts.start': () => ({
      id: (playOrder.find(({ watched }) => !watched) ?? playOrder.at(-1))?.id ?? null
    })
  } satisfies Parameters<typeof rpcHandlersTransport>[0];

  return {
    handlers,
    set: (next: readonly Short[]) => {
      playOrder = next;
    },
    add: (...shorts: readonly Short[]) => {
      playOrder = [...playOrder, ...shorts];
    }
  };
}
