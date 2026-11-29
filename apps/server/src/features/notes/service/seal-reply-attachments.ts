/** @file Seals the input attachment set before publishing a reply. */

import { publicationTransaction } from '@study/server';

import { ReplyStore } from '#server/features/notes/store/reply-operations';

export function sealReplyAttachments(input: { requestId: string }) {
  return publicationTransaction((tx) => {
    return tx.store(ReplyStore).sealReplyAttachments(input);
  });
}
