/** @file Reads the citations retained by one message version. */

import type { replyVersionInputSchema } from '@study/contracts';
import { StudyError } from '@study/contracts';
import { and, eq, message_versions, messages } from '@study/db';
import type { StoreResources } from '@study/server';

import { makeHelpers } from './message-rows.ts';

/** Message version citations over one transaction. */
export function makeMessageCitationRows(resources: StoreResources) {
  const helpers = makeHelpers(resources);

  return {
    messageVersionCitations({ noteId, messageId, versionId }: typeof replyVersionInputSchema.Type) {
      const version = resources.db.orm
        .select({ id: message_versions.id })
        .from(message_versions)
        .innerJoin(messages, eq(messages.id, message_versions.message_id))
        .where(
          and(
            eq(messages.note_id, noteId),
            eq(messages.id, messageId),
            eq(message_versions.id, versionId)
          )
        )
        .get();

      if (!version) throw new StudyError('not_found', 'Message version not found');

      return { noteId, messageId, versionId, citations: helpers.readCitations(versionId) };
    }
  };
}
