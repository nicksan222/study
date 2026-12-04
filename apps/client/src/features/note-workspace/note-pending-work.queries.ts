import type { NoteWorkItem } from '@study/contracts';

import { rpc } from '#client/lib/api/rpc.ts';

import { usePromiseAction } from './promise-action';

export type { NoteWorkItem };

export function useStopNoteWork() {
  return usePromiseAction(async (item: NoteWorkItem) => {
    if (item.kind === 'transform')
      await rpc.pages.cancelTransform.call({ requestId: item.requestId });
    else await rpc.workflows.cancelExecution.call({ id: item.execution.id, mode: 'safe' });
  });
}
