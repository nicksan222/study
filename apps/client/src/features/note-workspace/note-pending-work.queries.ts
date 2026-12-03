import type { noteWorkItemSchema } from '@study/contracts';
import { rpc } from '@study/contracts/react';

import { usePromiseMutation } from '#client/lib/study-client/promise-mutation.ts';

export type NoteWorkItem = typeof noteWorkItemSchema.Type;

export function useStopNoteWork() {
  return usePromiseMutation(async (item: NoteWorkItem) => {
    if (item.kind === 'transform')
      await rpc.pages.cancelTransform.call({ requestId: item.requestId });
    else await rpc.workflows.cancelExecution.call({ id: item.execution.id, mode: 'safe' });
  });
}
