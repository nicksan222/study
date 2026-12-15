import type { MessageId, VersionId } from '../../../../api/ids.ts';
import { defineTable, integer, text } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { message_versions } from './message-versions.ts';
import { messages } from './messages.ts';

/** One answer receipt per immutable question version. */
export const note_question_answers = defineTable({
  role: 'internal',
  reason: 'Private operational state outside searchable published content'
})('note_question_answers', {
  version_id: integer()
    .$type<VersionId>()
    .primaryKey()
    .references(() => message_versions.id, { onDelete: 'cascade' }),
  request_id: text().notNull().unique(),
  question_guard: integer({ mode: 'boolean' }).notNull().default(true),
  answer_version_id: integer()
    .$type<VersionId>()
    .notNull()
    .references(() => message_versions.id, { onDelete: 'cascade' }),
  answer_message_id: integer()
    .$type<MessageId>()
    .notNull()
    .references(() => messages.id, { onDelete: 'cascade' })
});

export const noteQuestionAnswersSeeder = defineSeeder(note_question_answers, {
  references: (reference) => ({
    version: reference.required(message_versions, { version_id: 'id' }),
    answerVersion: reference.required(message_versions, { answer_version_id: 'id' }),
    answerMessage: reference.required(messages, { answer_message_id: 'id' })
  })
});
