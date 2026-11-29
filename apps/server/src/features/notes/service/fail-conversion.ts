/** @file Settles a failed conversion under a publication guard. */

import type { replyRequestSchema } from '@study/contracts';
import { publicationTransaction } from '@study/server';

import { ReplyStore } from '#server/features/notes/store/reply-operations';

export function failConversion(input: typeof replyRequestSchema.Type) {
  return publicationTransaction((tx) => tx.store(ReplyStore).failConversion(input));
}
