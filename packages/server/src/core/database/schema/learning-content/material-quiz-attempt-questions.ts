import type {
  MatchingDefinitionId,
  MaterialVersionId,
  QuizAttemptId,
  QuizQuestionId
} from '../../../../api/ids.ts';
import {
  check,
  defineTable,
  integer,
  primaryKey,
  sql,
  text,
  uniqueIndex
} from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { material_quiz_attempts } from './material-quiz-attempts.ts';
import { material_quiz_questions } from './material-quiz-questions.ts';
import { attemptVersionReferences } from './shared.ts';

export const material_quiz_attempt_questions = defineTable({
  role: 'internal',
  reason: 'Private operational state outside searchable published content'
})(
  'material_quiz_attempt_questions',
  {
    attempt_id: integer().$type<QuizAttemptId>().notNull(),
    version_id: integer().$type<MaterialVersionId>().notNull(),
    question_id: integer().$type<QuizQuestionId>().notNull(),
    position: integer().$type<bigint>().notNull(),
    matching_order: text({ mode: 'json' }).$type<MatchingDefinitionId[]>()
  },
  (t) => [
    primaryKey({ columns: [t.attempt_id, t.question_id] }),
    uniqueIndex('material_quiz_attempt_questions_position').on(t.attempt_id, t.position),
    ...attemptVersionReferences(t),
    check(
      'material_quiz_attempt_questions_position_check',
      sql`typeof(position) = 'integer' AND position >= 0`
    )
  ]
);

export const materialQuizAttemptQuestionsSeeder = defineSeeder(material_quiz_attempt_questions, {
  references: (reference) => ({
    attempt: reference.required(material_quiz_attempts, {
      attempt_id: 'id',
      version_id: 'version_id'
    }),
    question: reference.required(
      material_quiz_questions,
      { question_id: 'id', version_id: 'version_id' },
      { state: 'published' }
    )
  })
});
