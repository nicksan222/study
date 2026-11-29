/** @file Reads a guarded reply snapshot and checks retained context targets. */

import { transaction } from '@study/server';

import { NoteContextStore } from '#server/features/notes/store/context';
import { QuestionStore } from '#server/features/notes/store/questions';
import { ReplyStore } from '#server/features/notes/store/reply-operations';

import { assertCapturedTarget } from './context.ts';

export function replySnapshot(input: { requestId: string }) {
  return transaction((tx) => {
    tx.store(QuestionStore).assertQuestionAnswer(input);
    const snapshot = tx.store(ReplyStore).replySnapshot(input);

    if (snapshot.context) {
      tx.store(NoteContextStore).noteContext(input);

      for (const target of snapshot.context.inputs) assertCapturedTarget(tx, target);
    }

    return snapshot;
  });
}
