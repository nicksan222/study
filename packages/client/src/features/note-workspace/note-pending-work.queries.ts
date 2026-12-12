import type { NoteWorkItem } from '@study/server/api';
import { useMutation } from '@tanstack/react-query';

import { orpc } from '#client/lib/api/index.ts';

export type { NoteWorkItem };

export function useStopNoteWork() {
  return useMutation({
    mutationFn: async (item: NoteWorkItem) => {
      if (item.kind === 'transform')
        await orpc.pages.cancelTransform.call({ requestId: item.requestId });
      else await orpc.workflows.cancelExecution.call({ id: item.execution.id, mode: 'safe' });
    }
  });
}
