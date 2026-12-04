import type { NoteWorkItem } from '@study/contracts';

import { orpc } from '#client/lib/api/index.ts';

import { usePromiseAction } from './promise-action';

export type { NoteWorkItem };

export function useStopNoteWork() {
  return usePromiseAction(async (item: NoteWorkItem) => {
    if (item.kind === 'transform')
      await orpc.pages.cancelTransform.call({ requestId: item.requestId });
    else await orpc.workflows.cancelExecution.call({ id: item.execution.id, mode: 'safe' });
  });
}
