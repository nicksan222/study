import type { WrittenExamInput } from '@study/server/api';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';

import { orpc } from '#client/lib/api/index.ts';

export type TrackExamRequest = (controller: AbortController | undefined) => void;

/** Abort an exam request when its owning screen goes away. */
export function useWrittenExamRequest(track?: TrackExamRequest) {
  const active = useRef<AbortController | undefined>(undefined);
  const request = useMutation({
    mutationFn: ({ input, signal }: { input: WrittenExamInput; signal: AbortSignal }) =>
      orpc.materials.writtenExam.call(input, { signal })
  });

  useEffect(() => () => active.current?.abort(), []);

  const run = async (input: WrittenExamInput) => {
    if (active.current) return undefined;

    const controller = new AbortController();

    active.current = controller;
    track?.(controller);
    request.reset();

    try {
      const result = await request.mutateAsync({ input, signal: controller.signal });

      return controller.signal.aborted ? undefined : result;
    } catch {
      return undefined;
    } finally {
      active.current = undefined;
      track?.(undefined);
    }
  };

  return { ...request, run, busy: () => active.current !== undefined };
}
