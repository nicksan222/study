/** @file Persists version bound classifications and unique question answer receipts. */

import type {
  questionClassificationSchema,
  questionVersionInputSchema,
  replyRequestSchema,
  setMessageKindInputSchema
} from '@study/contracts';
import { StudyError } from '@study/contracts';
import {
  and,
  eq,
  message_versions,
  messages,
  note_deletions,
  note_question_answers,
  workflowEvents
} from '@study/db';
import type { StoreResources } from '@study/server';

import { activeMessageCondition } from './archive.ts';
import { makeDiscardPending } from './pending.ts';

type QuestionVersionInput = typeof questionVersionInputSchema.Type;

type ReplyRequest = typeof replyRequestSchema.Type;

/** Question classifications and answer receipts over one transaction. */
export function makeQuestionRows({ db, clock, timestampClock }: StoreResources) {
  const current = makeCurrent({ db });
  const discardPending = makeDiscardPending({ db, clock, timestampClock });

  return {
    questionSnapshot(input: QuestionVersionInput) {
      const { row, version } = current(input);

      return {
        text: version.text,
        manual: row.question_origin === 'manual',
        kind: row.question_kind,
        scheduled: !!db.orm
          .select({ eventId: workflowEvents.eventId })
          .from(workflowEvents)
          .where(
            eq(
              workflowEvents.eventId,
              `question/${input.messageId}/${input.expectedActiveVersionId}`
            )
          )
          .get()
      };
    },

    findQuestionAnswer(input: QuestionVersionInput): ReplyRequest | undefined {
      const { row } = current(input);

      if (
        row.question_kind !== 'question' ||
        row.question_version_id !== input.expectedActiveVersionId
      )
        throw new StudyError('invalid_input', 'Message is not a question');

      const receipt = db.orm.query.note_question_answers
        .findFirst({ where: { version_id: input.expectedActiveVersionId } })
        .sync();

      if (!receipt) return undefined;

      const answer = db.orm.query.messages
        .findFirst({
          columns: { active_version_id: true },
          where: { id: receipt.answer_message_id }
        })
        .sync();

      return answer?.active_version_id
        ? {
            requestId: receipt.request_id,
            noteId: row.note_id,
            messageId: receipt.answer_message_id,
            versionId: receipt.answer_version_id
          }
        : undefined;
    },

    retireQuestionAnswer(input: QuestionVersionInput) {
      const { row } = current(input);
      const receipt = db.orm.query.note_question_answers
        .findFirst({ where: { version_id: input.expectedActiveVersionId } })
        .sync();

      if (receipt) {
        const answer = db.orm.query.message_versions
          .findFirst({ where: { id: receipt.answer_version_id } })
          .sync();

        if (answer && answer.message_id === row.id) discardPending(row, answer);
        else db.orm.delete(messages).where(eq(messages.id, receipt.answer_message_id)).run();
      }
    },

    setQuestionKind(input: typeof setMessageKindInputSchema.Type) {
      current(input);
      db.orm
        .update(messages)
        .set({
          question_kind: input.kind,
          question_origin: 'manual',
          question_version_id: input.expectedActiveVersionId
        })
        .where(eq(messages.id, input.messageId))
        .run();
    },

    publishQuestion(input: QuestionVersionInput & typeof questionClassificationSchema.Type) {
      const { row } = current(input);

      if (row.question_origin === 'manual') return false;

      db.orm
        .update(messages)
        .set({
          question_kind: input.kind,
          question_origin: 'automatic',
          question_version_id: input.expectedActiveVersionId
        })
        .where(eq(messages.id, input.messageId))
        .run();

      return true;
    },

    retainQuestionAnswer(input: QuestionVersionInput & { answer: ReplyRequest; guard?: boolean }) {
      current(input);
      const insert = db.orm.insert(note_question_answers).values({
        version_id: input.expectedActiveVersionId,
        request_id: input.answer.requestId,
        answer_message_id: input.answer.messageId,
        answer_version_id: input.answer.versionId,
        question_guard: input.guard ?? true
      });

      if (input.guard === false)
        insert.onConflictDoNothing({ target: note_question_answers.version_id }).run();
      else insert.run();
    },

    assertQuestionAnswer({ requestId }: { requestId: string }) {
      const receipt = db.orm.query.note_question_answers
        .findFirst({ where: { request_id: requestId } })
        .sync();

      if (!receipt || !receipt.question_guard) return;

      const version = db.orm.query.message_versions
        .findFirst({ where: { id: receipt.version_id } })
        .sync();

      if (!version) throw new StudyError('invalid_input', 'Question is unavailable');

      const { row } = current({
        messageId: version.message_id,
        expectedActiveVersionId: version.id
      });

      if (row.question_kind !== 'question')
        throw new StudyError('invalid_input', 'Question classification changed');
    }
  };
}

/** Resolves an available user note while fencing stale or deleting note identities. */
function makeCurrent({ db }: Pick<StoreResources, 'db'>) {
  const isTextQuestion = (
    row: typeof messages.$inferSelect | undefined
  ): row is typeof messages.$inferSelect => !!row && row.role === 'user' && row.format === 'text';

  function isAnswerSelection(
    row: typeof messages.$inferSelect,
    version: typeof message_versions.$inferSelect
  ) {
    const active = db.orm
      .select()
      .from(message_versions)
      .where(eq(message_versions.id, row.active_version_id!))
      .get();

    return (
      row.question_version_id === version.id &&
      active?.message_id === row.id &&
      active.origin === 'answer' &&
      active.based_on === version.id
    );
  }

  const current = (input: QuestionVersionInput) => {
    const row = db.orm
      .select()
      .from(messages)
      .where(and(eq(messages.id, input.messageId), activeMessageCondition()))
      .get();

    if (
      !isTextQuestion(row) ||
      db.orm.select().from(note_deletions).where(eq(note_deletions.note_id, row.note_id)).get()
    )
      throw new StudyError('invalid_input', 'Question version is unavailable');

    const version = db.orm
      .select()
      .from(message_versions)
      .where(eq(message_versions.id, input.expectedActiveVersionId))
      .get();

    if (!version || version.message_id !== row.id || version.status !== 'complete')
      throw new StudyError('invalid_input', 'Question version is unavailable');

    if (row.active_version_id !== input.expectedActiveVersionId && !isAnswerSelection(row, version))
      throw new StudyError('invalid_input', 'Question version is unavailable');

    return { row, version };
  };

  return current;
}
