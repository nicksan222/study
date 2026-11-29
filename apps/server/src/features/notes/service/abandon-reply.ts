/** @file Marks a pending reply abandoned under its publication guard. */

import type { replyRequestSchema } from '@study/contracts';
import { publicationTransaction } from '@study/server';

import { ReplyStore } from '#server/features/notes/store/reply-operations';

export function abandonReply(input: typeof replyRequestSchema.Type) {
  return publicationTransaction((tx) => {
    return tx.store(ReplyStore).abandonReply(input);
  });
}
