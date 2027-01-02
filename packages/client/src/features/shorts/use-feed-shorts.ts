import type { ProjectId, Short, ShortId } from '@study/server/api';
import { skipToken, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';

import { orpc } from '#client/lib/api/index.ts';
import { useHeld } from '#client/lib/use-held.ts';

import { useShortRequests } from './shorts.queries.ts';
import { playOrderOf, requestSlides, shortSlides } from './slides.ts';
import type { ShortsFeedSlide } from './slides.ts';

/** No request makes more shorts than half a page of earlier ones, or than one full page. */
const EARLIER_PAGE = 60;

const LATER_PAGE = 30;

const WHOLE_REQUEST = 100;

/**
 * A subject's shorts in the order they play, loaded in both directions from the one it opens on,
 * then the requests that are still to become shorts.
 */
export function useFeedShorts(project: ProjectId | undefined) {
  const requests = useShortRequests(project);
  const { newest, opening, later, earlier, shorts } = useShortsAround(project);
  const missing = missingRead(newest, requests, [opening, later]);
  // A request ends as its shorts arrive, and its slide must not leave before they are there.
  const held = useHeld(
    requests.data,
    missing !== undefined || newest.isFetching || hasMoreComing(later)
  );
  const pendingRequests = held ?? NO_REQUESTS;

  const slides = useSlides(shorts, pendingRequests, earlier, later);
  const complete = held !== undefined && hasLoadedAll(later);

  return {
    // What did load leads nowhere without the shorts it opens on, so their error is shown alone.
    slides: missing?.isError ? [] : slides,
    earlier,
    later,
    opensOn: opening.data?.start,
    /** The last short there is, once everything up to it and after it is known. */
    last: complete ? shorts.at(-1)?.id : undefined,
    /** Whether shorts are still being written, or could not be and wait for a decision. */
    waiting: pendingRequests.length > 0,
    /** What the feed cannot be shown without, while it is missing. */
    missing
  };
}

type Read = Readonly<{ data: unknown; isError: boolean; refetch: () => unknown }>;

/** A subject without shorts has nowhere to open, so only its requests are left to wait for. */
function missingRead(
  newest: Read & Readonly<{ data?: ShortsPage }>,
  requests: Read,
  around: readonly Read[]
): Read | undefined {
  const needed = newest.data?.items.length ? [newest, ...around] : [newest, requests];

  return needed.find((query) => query.data === undefined);
}

/** The shorts before and after the one the feed opens on, and the reads they come from. */
function useShortsAround(project: ProjectId | undefined) {
  const newest = useQuery(
    orpc.shorts.list.queryOptions({ input: { limit: 1, projectId: project } })
  );
  const opening = useOpening(project, newest.data?.items[0]);
  const later = useLaterShorts(project, opening.data);
  // The feed must not show anything before the shorts it opens on, or it would open there instead.
  const earlier = useEarlierShorts(project, later.data && opening.data);
  const shorts = useMemo(
    () => inPlayOrder(earlier.data?.pages, later.data?.pages),
    [earlier.data, later.data]
  );

  return { newest, opening, later, earlier, shorts };
}

type PendingRequests = NonNullable<ReturnType<typeof useShortRequests>['data']>;

const NO_REQUESTS: PendingRequests = [];

const hasLoadedAll = (query: ReturnType<typeof useLaterShorts>) =>
  query.isSuccess && !query.hasNextPage;

const hasMoreComing = (query: ReturnType<typeof useLaterShorts>) =>
  query.isFetching || query.hasNextPage;

/** The shorts, with what stands in for those that did not load or are still being written. */
const useSlides = (
  shorts: Short[],
  requests: PendingRequests,
  earlier: ReturnType<typeof useEarlierShorts>,
  later: ReturnType<typeof useLaterShorts>
) =>
  useMemo(
    (): ShortsFeedSlide[] => [
      ...unloadedSlides('unloaded-earlier', earlier),
      ...shortSlides(shorts),
      ...unloadedSlides('unloaded-later', later),
      ...requestSlides(requests, shorts)
    ],
    [shorts, requests, earlier, later]
  );

type ShortsPage = Readonly<{ items: Short[]; next: ShortId | null }>;

/** Joins the earlier pages, which are read backwards, with the ones that follow them. */
const inPlayOrder = (earlier: readonly ShortsPage[] = [], later: readonly ShortsPage[] = []) => [
  ...earlier.toReversed().flatMap((page) => playOrderOf(wholeRequests(page))),
  ...later.flatMap((page) => page.items)
];

export type PagedShorts = Pick<
  ReturnType<typeof useLaterShorts>,
  'hasNextPage' | 'isFetchingNextPage' | 'isFetchNextPageError' | 'fetchNextPage'
>;

/**
 * Stands where shorts could not be loaded. A first page that failed is asked for again; after it,
 * the page that is missing.
 */
function unloadedSlides(
  id: Extract<ShortsFeedSlide, { kind: 'unloaded' }>['id'],
  query: ReturnType<typeof useEarlierShorts>
): ShortsFeedSlide[] {
  if (!query.isFetchNextPageError && !query.isLoadingError) return [];

  const retry = () => void (query.data === undefined ? query.refetch() : query.fetchNextPage());

  return [{ kind: 'unloaded', id, retry }];
}

type Opening = Readonly<{ start: ShortId; requestId: Short['requestId']; first: ShortId }>;

/** Where the feed opens. It stays the same for a whole visit, while watching moves the start on. */
function useOpening(project: ProjectId | undefined, newest: Short | undefined) {
  return useQuery({
    queryKey: ['shorts-opening', String(project)],
    queryFn: newest === undefined ? skipToken : () => findOpening(project, newest),
    staleTime: Infinity,
    gcTime: 0
  });
}

async function findOpening(project: ProjectId | undefined, newest: Short): Promise<Opening> {
  const start =
    project === undefined ? null : (await orpc.shorts.start.call({ projectId: project })).id;
  const short = start === null ? newest : await orpc.shorts.get.call({ id: start });
  const { items } = await orpc.shorts.list.call({
    requestId: short.requestId,
    limit: WHOLE_REQUEST
  });

  return {
    start: short.id,
    requestId: short.requestId,
    // The parts of a request count down as they play, so its last one has the lowest id.
    first: items.at(-1)?.id ?? short.id
  };
}

/** The whole request the feed opens on, then everything made after it. */
function useLaterShorts(projectId: ProjectId | undefined, opening: Opening | undefined) {
  return useInfiniteQuery(
    orpc.shorts.list.infiniteOptions({
      input:
        opening === undefined
          ? skipToken
          : (after: ShortId | undefined) =>
              after === undefined
                ? { requestId: opening.requestId, limit: WHOLE_REQUEST }
                : { order: 'oldest' as const, after, limit: LATER_PAGE, projectId },
      initialPageParam: undefined,
      // `after` must name a short that still exists, and any part of the opening request may go.
      getNextPageParam: (page, pages) =>
        pages.length === 1 ? (page.items.at(-1)?.id ?? opening?.first) : (page.next ?? undefined)
    })
  );
}

/** Everything made before that request, read backwards. */
function useEarlierShorts(projectId: ProjectId | undefined, opening: Opening | undefined) {
  return useInfiniteQuery(
    orpc.shorts.list.infiniteOptions({
      input:
        opening === undefined
          ? skipToken
          : (before: ShortId | undefined) => ({
              before: before ?? opening.first,
              limit: EARLIER_PAGE,
              projectId
            }),
      initialPageParam: undefined,
      getNextPageParam: (page) => (page.next === null ? undefined : wholeRequests(page).at(-1)?.id)
    })
  );
}

/** The last request of a page may go on in the next one, which then has all of it. */
function wholeRequests({ items, next }: ShortsPage) {
  const cut = next === null ? undefined : items.at(-1)?.requestId;

  return items.filter((short) => short.requestId !== cut);
}
