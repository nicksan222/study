import type { NoteId } from '@study/server/api';
import { queryOptions, useQuery } from '@tanstack/react-query';

import { orpc, toStudyError } from '#client/lib/api/index.ts';
import { localFamily } from '#client/lib/local-state.ts';

type DeletionAttempt = { started: boolean; pending: boolean; announced?: string };

export const deletionAttempt = localFamily((_id: NoteId): DeletionAttempt => ({
  started: false,
  pending: false
}));

export function deletionReceiptOptions(id: NoteId, enabled = true) {
  return queryOptions({
    ...orpc.notes.noteDeletion.queryOptions({ input: { id }, enabled }),
    // No receipt is the normal answer for a live notebook; as data it survives every refetch.
    queryFn: async ({ signal }) => {
      try {
        return await orpc.notes.noteDeletion.call({ id }, { signal });
      } catch (error) {
        if (toStudyError(error).kind === 'not_found') return null;

        throw error;
      }
    }
  });
}

export function useDeletionReceipt(id: NoteId, enabled = true) {
  return useQuery(deletionReceiptOptions(id, enabled));
}
