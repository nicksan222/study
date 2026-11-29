/** @file Previews exact history pruning with feature participants. */

import type { historyScopeSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { DeletionParticipants } from './deletion-policy.ts';
import { previewHistoryInTransaction } from './history-policy.ts';

export function previewHistoryPrune(input: typeof historyScopeSchema.Type) {
  return DeletionParticipants.use((participants) =>
    transaction((tx) => previewHistoryInTransaction(tx, input, participants))
  );
}
