import type { ProjectId, Short } from '@study/server/api';
import { act, renderHook, waitFor } from '@testing-library/react';

import { test } from '#client/test/scenarios.tsx';
import {
  requestFixture,
  shortFixture,
  shortsLibrary,
  singleShorts
} from '#client/test/shorts-library.ts';

import { playedShort } from './slide-kinds.tsx';
import { useFeedShorts } from './use-feed-shorts.ts';

const PROJECT = 1n as ProjectId;

const numbers = (first: number, last: number) =>
  Array.from({ length: last - first + 1 }, (_, index) => BigInt(first + index));

/** Requests of two parts, whose higher number plays first. */
const pairs = (count: number) =>
  numbers(1, count).flatMap((pair) =>
    [0, 1].map((back) =>
      shortFixture(Number(pair) * 2 - back, { requestId: `pair-${pair}`, watched: true })
    )
  );

test('plays every short once and in order, however the pages cut it', async ({ rpc, expect }) => {
  const shorts: Short[] = pairs(100).map((short) => ({ ...short, watched: short.id <= 110n }));

  rpc.given({ 'shorts.requests': [] });
  rpc.handle(shortsLibrary(shorts).handlers);
  const { result } = renderHook(() => useFeedShorts(PROJECT), { wrapper: rpc.wrapper });
  const playing = () => result.current.slides.flatMap((slide) => playedShort(slide)?.id ?? []);

  await waitFor(() => expect(result.current.earlier.data).toBeDefined());
  expect(result.current.opensOn).toBe(112n);
  expect(result.current.last).toBeUndefined();

  for (const direction of ['earlier', 'later'] as const)
    while (result.current[direction].hasNextPage)
      await act(async () => void (await result.current[direction].fetchNextPage()));

  await waitFor(() => expect(playing()).toEqual(shorts.map(({ id }) => id)));
  expect(result.current.last).toBe(199n);
});

test('plays each short once after the last part of the opening request is deleted', async ({
  rpc,
  expect
}) => {
  const series = numbers(1, 6)
    .toReversed()
    .map((id) => shortFixture(Number(id)));
  const library = shortsLibrary(series);

  rpc.given({ 'shorts.requests': [] });
  rpc.handle(library.handlers);
  const { result } = renderHook(() => useFeedShorts(PROJECT), { wrapper: rpc.wrapper });
  const playing = () => result.current.slides.flatMap((slide) => playedShort(slide)?.id ?? []);

  await waitFor(() => expect(result.current.later.hasNextPage).toBe(true));
  await act(async () => void (await result.current.later.fetchNextPage()));
  await waitFor(() => expect(result.current.last).toBe(1n));

  library.set(series.filter(({ id }) => id !== 1n));
  await act(() => rpc.update({}));

  await waitFor(() => expect(result.current.last).toBe(2n));
  expect(playing()).toEqual([6n, 5n, 4n, 3n, 2n]);
});

test('adds new shorts at the end, and lets their request go only then', async ({ rpc, expect }) => {
  const library = shortsLibrary(singleShorts(1, 2, { projectId: PROJECT }));
  const writing = requestFixture({ id: 'request-3', projectId: PROJECT, status: 'writing' });
  const seen: string[][] = [];

  rpc.given({ 'shorts.requests': [writing, requestFixture({ projectId: 2n as ProjectId })] });
  rpc.handle(library.handlers);
  const { result } = renderHook(
    () => {
      const feed = useFeedShorts(PROJECT);

      seen.push(feed.slides.map(({ id }) => id));

      return feed;
    },
    { wrapper: rpc.wrapper }
  );

  await waitFor(() => expect(result.current.later.hasNextPage).toBe(true));
  await act(async () => void (await result.current.later.fetchNextPage()));
  await waitFor(() => expect(result.current.waiting).toBe(true));
  expect(seen.at(-1)).toEqual(['short-1', 'short-2', 'request-request-3']);

  const before = seen.length;

  library.add(...singleShorts(3, 3, { projectId: PROJECT }));
  await act(() => rpc.update({ 'shorts.requests': [] }));
  await waitFor(() => expect(result.current.waiting).toBe(false));

  expect(seen.at(-1)).toEqual(['short-1', 'short-2', 'short-3', 'question-1']);
  expect(seen.slice(before).filter((slides) => slides.length < 3)).toEqual([]);
});
