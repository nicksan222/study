/** @file Publishes a reply version and schedules titles when enabled. */

import type { publishReplyInputSchema } from '@study/contracts';
import { publicationTransaction } from '@study/server';
import { Option } from 'effect';

import { NoteContextStore } from '#server/features/notes/store/context';
import { QuestionStore } from '#server/features/notes/store/questions';
import { ReplyStore } from '#server/features/notes/store/reply-operations';
import { ReplyRequestStore } from '#server/features/notes/store/reply-requests';
import { readLanguage, readWorkspacePreferences } from '#server/features/settings/index';

import { assertCapturedTarget } from './context.ts';
import { scheduleAutomaticTitle } from './generation-events.ts';

export function publishReply(input: typeof publishReplyInputSchema.Type) {
  return publicationTransaction((tx) => {
    const preferences = readWorkspacePreferences(tx);
    const language = readLanguage(tx);
    const context = tx.store(NoteContextStore).findNoteContext({ requestId: input.requestId });

    if (Option.isSome(context))
      for (const target of context.value.inputs) assertCapturedTarget(tx, target);

    tx.store(QuestionStore).assertQuestionAnswer(input);
    const versionId = tx.store(ReplyStore).publishReply({ ...input, language });

    if (preferences.autoTitleNotes) {
      const reply = tx.store(ReplyRequestStore).findReplyRequest({ requestId: input.requestId });

      if (Option.isSome(reply)) scheduleAutomaticTitle(tx, reply.value.noteId);
    }

    return versionId;
  });
}
