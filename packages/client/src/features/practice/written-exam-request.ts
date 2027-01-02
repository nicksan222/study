import { StudyError } from '@study/server/api';
import type { WrittenExamInput } from '@study/server/api';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';

import { toStudyError } from '#client/lib/api/errors.ts';
import { orpc } from '#client/lib/api/index.ts';

export type TrackExamRequest = (controller: AbortController | undefined) => void;

/** Whether a selected page is gone, archived or outside the subject; unknown counts as available. */
async function lostPage({ projectId, inputs }: WrittenExamInput, signal: AbortSignal) {
  const lost = await Promise.all(
    inputs.map(async (input) => {
      if (input.kind !== 'page') return false;

      try {
        const { pageId } = await orpc.pages.version.call({ id: input.versionId }, { signal });
        const page = await orpc.pages.get.call({ id: pageId }, { signal });

        return page.archivedAt !== null || !page.projectIds.includes(projectId);
      } catch (error) {
        return toStudyError(error).kind === 'not_found';
      }
    })
  );

  return lost.includes(true);
}

/** Abort an exam request when its owning screen goes away. */
export function useWrittenExamRequest(track?: TrackExamRequest) {
  const active = useRef<AbortController | undefined>(undefined);
  const request = useMutation({
    mutationFn: async ({ input, signal }: { input: WrittenExamInput; signal: AbortSignal }) => {
      try {
        return await orpc.materials.writtenExam.call(input, { signal });
      } catch (cause) {
        if (toStudyError(cause).kind === 'invalid_input' && (await lostPage(input, signal)))
          throw new StudyError('not_found', 'A selected page is unavailable', { cause });

        throw cause;
      }
    }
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
