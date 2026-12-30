import type { ProjectId, Short, ShortId } from '@study/server/api';
import { useAttachmentPreviewUrl } from '@study/ui';
import { useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query';

import { orpc } from '#client/lib/api/index.ts';

const PAGE_SIZE = 30;

/** A drawing is up to megabytes, so it leaves memory soon after its slide does. */
const DRAWING_KEPT_MS = 30_000;

export function useShorts(projectId: ProjectId | undefined) {
  return useInfiniteQuery(
    orpc.shorts.list.infiniteOptions({
      input: (before: ShortId | undefined) => ({ limit: PAGE_SIZE, before, projectId }),
      initialPageParam: undefined,
      getNextPageParam: (page) => page.next ?? undefined
    })
  );
}

/** Topics still being written, and those that could not be. */
export function useShortRequests(projectId: ProjectId | undefined) {
  return useQuery(
    orpc.shorts.requests.queryOptions({
      select: (requests) =>
        requests.filter((request) => projectId === undefined || request.projectId === projectId)
    })
  );
}

export const useShortsStorage = () => useQuery(orpc.shorts.storage.queryOptions());

/** Whether this browser or app can make videos; that does not change while it is open. */
export const useShortsAvailability = () =>
  useQuery(orpc.shorts.availability.queryOptions({ staleTime: Infinity, refetchInterval: false }));

export const useCreateShorts = () => useMutation(orpc.shorts.create.mutationOptions());

export const useRedrawShort = () => useMutation(orpc.shorts.redraw.mutationOptions());

export const useDeleteShort = () => useMutation(orpc.shorts.delete.mutationOptions());

export function useShortRequestControls() {
  return {
    retry: useMutation(orpc.shorts.retry.mutationOptions()),
    discard: useMutation(orpc.shorts.deleteRequest.mutationOptions())
  };
}

export function useShortVideo(short: Short) {
  const { data, isError, refetch } = useQuery({
    queryKey: ['short-video', ...drawingKey(short)],
    queryFn: async () => fileOf(await orpc.shorts.video.call({ id: short.id }), 'video/mp4'),
    staleTime: Infinity,
    gcTime: DRAWING_KEPT_MS
  });

  return { url: useAttachmentPreviewUrl(data), isError, refetch };
}

export function useShortPoster(short: Short) {
  const { data } = useQuery({
    queryKey: ['short-poster', ...drawingKey(short)],
    queryFn: async () => fileOf(await orpc.shorts.poster.call({ id: short.id }), 'image/jpeg'),
    staleTime: Infinity,
    gcTime: DRAWING_KEPT_MS
  });

  return useAttachmentPreviewUrl(data);
}

/**
 * Keyed by the drawing rather than by the procedure: every other change to shorts refreshes the
 * procedure's reads, which would send a playing video back to its start. A short's style is not
 * part of it, since that changes when a new drawing starts and its files only when it ends.
 */
const drawingKey = (short: Short) => [
  String(short.id),
  String(short.bytes),
  String(short.durationMs)
];

const fileOf = (bytes: Uint8Array, type: string) => new Blob([new Uint8Array(bytes)], { type });
