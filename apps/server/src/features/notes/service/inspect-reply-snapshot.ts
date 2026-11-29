/** @file Reads a retained reply snapshot by request ID. */

import { transaction } from '@study/server';

import { RetainedReplySnapshotStore } from '#server/features/notes/store/reply-retention';

export function inspectReplySnapshot(input: { requestId: string }) {
  return transaction((tx) => tx.store(RetainedReplySnapshotStore).retainedReplySnapshot(input));
}
