import type { ProjectId, Short, ShortId } from '@study/server/api';
import { useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import { orpc } from '#client/lib/api/index.ts';

const PAGE_SIZE = 30;
const VIDEO_KEPT_MS = 30_000;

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
  const requests = useQuery(orpc.shorts.requests.queryOptions());
  return (requests.data ?? []).filter(
    (request) => projectId === undefined || request.projectId === projectId
  );
}

export const useShortsStorage = () => useQuery(orpc.shorts.storage.queryOptions());

/** Whether this browser or app can make videos; that does not change while it is open. */
export const useShortsAvailability = () =>
  useQuery(orpc.shorts.availability.queryOptions({ staleTime: Infinity, refetchInterval: false }));

export const useCreateShorts = () => useMutation(orpc.shorts.create.mutationOptions());
export const useRedrawShort = () => useMutation(orpc.shorts.redraw.mutationOptions());
export const useDeleteShort = () => useMutation(orpc.shorts.delete.mutationOptions());
export const useMarkSeen = () => useMutation(orpc.shorts.markSeen.mutationOptions());

export function useShortRequestControls() {
  return {
    retry: useMutation(orpc.shorts.retry.mutationOptions()),
    discard: useMutation(orpc.shorts.deleteRequest.mutationOptions())
  };
}

/**
 * Keyed by the drawing rather than by the procedure: every other change to shorts refreshes the
 * procedure's reads, which would send a playing video back to its start.
 */
export function useShortVideo(short: Short, wanted: boolean) {
  const video = useQuery({
    queryKey: ['short-video', ...drawingKey(short)],
    queryFn: () => orpc.shorts.video.call({ id: short.id }),
    enabled: wanted,
    staleTime: Infinity,
    gcTime: VIDEO_KEPT_MS
  });
  return { ...video, url: useObjectUrl(video.data, 'video/mp4') };
}

export function useShortPoster(short: Short, wanted: boolean) {
  const poster = useQuery({
    queryKey: ['short-poster', ...drawingKey(short)],
    queryFn: () => orpc.shorts.poster.call({ id: short.id }),
    enabled: wanted,
    staleTime: Infinity
  });
  return useObjectUrl(poster.data, 'image/jpeg');
}

const drawingKey = (short: Short) => [String(short.id), short.style, String(short.bytes)];

function useObjectUrl(bytes: Uint8Array | undefined, type: string) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (bytes === undefined) return;
    const created = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type }));
    setUrl(created);
    return () => {
      setUrl(undefined);
      URL.revokeObjectURL(created);
    };
  }, [bytes, type]);
  return url;
}
