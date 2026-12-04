/** @file Captures, prepares, abandons and publishes reply requests for note messages. */

import type {
  convertMessageInputSchema,
  reanswerInputSchema,
  replyRequestInputSchema,
  replyRequestSchema,
  replySnapshotInputSchema,
  rewriteMessageInputSchema,
  runSelectionContextSchema
} from '@study/contracts';
import { StudyError } from '@study/contracts';
import { and, eq, message_versions, messages, note_reply_requests, sql } from '@study/db';
import type { StoreResources } from '@study/server';
import { Schema } from 'effect';

import { makeReplyAttachments } from './reply-attachments.ts';
import { makeReplyCapture } from './reply-capture.ts';
import { generationMatches, replyTargetPredicate } from './reply-identity.ts';
import { makeReplyPending } from './reply-pending.ts';
import { makeReplyPublicationRows } from './reply-publication.ts';
import type { requestInput } from './reply-schemas.ts';
import { codec } from './reply-schemas.ts';
import { makeReplySealingRows } from './reply-sealing.ts';
import { makeReplySnapshots } from './reply-snapshots.ts';

type ReplyRequest = typeof replyRequestSchema.Type;

/** Keeps only the request identity of a captured snapshot. */
function replyRequest({ requestId, noteId, messageId, versionId }: ReplyRequest): ReplyRequest {
  return { requestId, noteId, messageId, versionId };
}

/** Reply requests and their pending versions over one transaction. */
export function makeReplyRows(resources: StoreResources) {
  const { db } = resources;
  const { snapshot } = makeReplyCapture(resources);
  const { readReplySnapshot, replyContext } = makeReplySnapshots(resources);
  const { assertSnapshotAttachments } = makeReplyAttachments(resources);
  const { discardPending, retirePending, prepareReply } = makeReplyPending(resources);

  /** Rejects overlapping generation while allowing completed and failed history. */
  function requireNoActiveVersion(messageId: typeof message_versions.$inferSelect.message_id) {
    const active = db.orm
      .select({ id: message_versions.id })
      .from(message_versions)
      .where(
        and(
          eq(message_versions.message_id, messageId),
          sql`${message_versions.status} IN ('pending', 'writing')`
        )
      )
      .get();

    if (active) throw new StudyError('invalid_input', 'Message already has pending work');
  }

  return {
    ...makeReplySealingRows(resources),
    ...makeReplyPublicationRows(resources),

    replySnapshot(input: typeof replySnapshotInputSchema.Type) {
      return readReplySnapshot(input);
    },

    retainedReplySnapshot({ requestId }: typeof replySnapshotInputSchema.Type) {
      return replyContext(requestId, false).result;
    },

    findReplyRequest({ requestId }: typeof replySnapshotInputSchema.Type) {
      const row = db.orm.query.note_reply_requests
        .findFirst({ columns: { snapshot: true }, where: { request_id: requestId } })
        .sync();

      if (!row) return undefined;

      const saved = Schema.decodeUnknownSync(codec)(row.snapshot);

      assertSnapshotAttachments(saved, true);

      return replyRequest(saved);
    },

    failConversion(input: ReplyRequest) {
      const found = db.orm
        .select({ origin: message_versions.origin, status: message_versions.status })
        .from(message_versions)
        .innerJoin(messages, eq(messages.id, message_versions.message_id))
        .where(
          and(
            replyTargetPredicate(input),
            eq(message_versions.generation_request_id, input.requestId)
          )
        )
        .get();

      if (!found || found.origin !== 'convert' || found.status === 'complete') return false;

      db.orm
        .update(message_versions)
        .set({ status: 'failed' })
        .where(eq(message_versions.id, input.versionId))
        .run();

      return true;
    },

    abandonReply(input: ReplyRequest) {
      const request = db.orm
        .select()
        .from(note_reply_requests)
        .where(eq(note_reply_requests.request_id, input.requestId))
        .get();

      if (!request || request.note_id !== input.noteId || request.version_id !== input.versionId)
        return false;

      const version = db.orm
        .select()
        .from(message_versions)
        .where(eq(message_versions.id, request.version_id))
        .get();

      if (!version || version.status === 'complete') return false;

      const message = db.orm
        .select()
        .from(messages)
        .where(eq(messages.id, version.message_id))
        .get();

      if (
        !message ||
        message.note_id !== request.note_id ||
        message.id !== input.messageId ||
        !generationMatches(version, Schema.decodeUnknownSync(codec)(request.snapshot), message.role)
      )
        throw new StudyError('invalid_input', 'invalid reply target');

      discardPending(message, version);

      return true;
    },

    prepareReply(input: typeof replyRequestInputSchema.Type) {
      prepareReply(input);
    },

    retireTargetPending({ messageId }: typeof reanswerInputSchema.Type) {
      const message = db.orm.query.messages.findFirst({ where: { id: messageId } }).sync();

      if (!message) throw new StudyError('not_found', 'message not found');

      retirePending(message, true);
    },

    requestConversion(input: typeof convertMessageInputSchema.Type) {
      /** Fence both new requests and failed retries against the active base version. */
      function requireCurrentTarget() {
        const message = db.orm
          .select()
          .from(messages)
          .where(eq(messages.id, input.messageId))
          .get();

        if (
          !message ||
          message.role !== 'user' ||
          message.active_version_id !== input.expectedActiveVersionId
        )
          throw new StudyError('invalid_input', 'Conversion target changed');

        return message;
      }

      const existing = db.orm
        .select()
        .from(note_reply_requests)
        .innerJoin(message_versions, eq(message_versions.id, note_reply_requests.version_id))
        .where(
          and(
            eq(message_versions.message_id, input.messageId),
            eq(message_versions.based_on, input.expectedActiveVersionId),
            eq(message_versions.origin, 'convert')
          )
        )
        .all();

      for (const row of existing) {
        const saved = Schema.decodeUnknownSync(codec)(row.note_reply_requests.snapshot);

        if (saved.generation?.conversion?.strategyId === input.strategyId) {
          const retry = row.message_versions.status === 'failed';

          if (retry) {
            requireCurrentTarget();
            requireNoActiveVersion(input.messageId);
            db.orm
              .update(message_versions)
              .set({ status: 'pending' })
              .where(eq(message_versions.id, saved.versionId))
              .run();
          }

          return { ...replyRequest(saved), created: retry };
        }
      }

      const message = requireCurrentTarget();

      requireNoActiveVersion(input.messageId);

      const result = snapshot(
        { noteId: message.note_id, requestId: crypto.randomUUID() },
        {
          messageId: message.id,
          origin: 'convert',
          instruction: null,
          conversion: {
            strategyId: input.strategyId,
            baseVersionId: input.expectedActiveVersionId
          }
        }
      );

      return { ...replyRequest(result), created: true };
    },

    requestTarget(
      input: Omit<typeof rewriteMessageInputSchema.Type, 'origin'> & {
        origin: 'answer' | 'improve' | 'summarize' | 'instruction';
        requestId: string;
        context?: typeof runSelectionContextSchema.Type;
      }
    ) {
      const message = db.orm.select().from(messages).where(eq(messages.id, input.messageId)).get();

      if (!message) throw new StudyError('not_found', 'message not found');

      const instruction = input.instruction?.trim() || null;

      if (input.origin === 'instruction' && instruction === null)
        throw new StudyError('invalid_input', 'invalid instruction');

      retirePending(message, true);

      const result = snapshot(
        { noteId: message.note_id, requestId: input.requestId, context: input.context },
        {
          messageId: message.id,
          origin: input.origin,
          instruction
        }
      );

      return replyRequest(result);
    },

    requestQuestionReply(input: typeof requestInput.Type) {
      if (!input.context || input.context.messages.at(-1)?.role !== 'user')
        throw new StudyError('invalid_input', 'Question requires a captured user target');

      const question = input.context.messages.at(-1)!;

      return replyRequest(
        snapshot(input, {
          messageId: question.messageId,
          origin: 'answer',
          instruction: null,
          questionVersionId: question.versionId
        })
      );
    },

    requestReply(input: typeof requestInput.Type) {
      prepareReply(input);

      return replyRequest(snapshot(input));
    }
  };
}
