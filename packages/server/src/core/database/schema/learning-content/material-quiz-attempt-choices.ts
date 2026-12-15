import type { QuizAttemptId, QuizChoiceId, QuizQuestionId } from '../../../../api/ids.ts';
import { check, defineTable, integer, primaryKey, sql, uniqueIndex } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { material_quiz_attempt_questions } from './material-quiz-attempt-questions.ts';
import { material_quiz_choices } from './material-quiz-choices.ts';
import { cascadeReference, choiceQuestionReference } from './shared.ts';

export const material_quiz_attempt_choices = defineTable({
  role: 'internal',
  reason: 'Private operational state outside searchable published content'
})(
  'material_quiz_attempt_choices',
  {
    attempt_id: integer().$type<QuizAttemptId>().notNull(),
    question_id: integer().$type<QuizQuestionId>().notNull(),
    choice_id: integer().$type<QuizChoiceId>().notNull(),
    position: integer().$type<bigint>().notNull()
  },
  (t) => [
    primaryKey({ columns: [t.attempt_id, t.choice_id] }),
    uniqueIndex('material_quiz_attempt_choices_position').on(
      t.attempt_id,
      t.question_id,
      t.position
    ),
    // Keeps presentation rows scoped to questions selected by the owning attempt.
    cascadeReference(
      [t.attempt_id, t.question_id],
      [material_quiz_attempt_questions.attempt_id, material_quiz_attempt_questions.question_id]
    ),
    choiceQuestionReference(t),
    check(
      'material_quiz_attempt_choices_position_check',
      sql`typeof(position) = 'integer' AND position >= 0`
    )
  ]
);

export const materialQuizAttemptChoicesSeeder = defineSeeder(material_quiz_attempt_choices, {
  // The choice comes first, so the attempt presents the question that owns it.
  references: (reference) => ({
    choice: reference.required(
      material_quiz_choices,
      { choice_id: 'id', question_id: 'question_id' },
      { state: 'published' }
    ),
    attempt: reference.required(material_quiz_attempt_questions, {
      attempt_id: 'attempt_id',
      question_id: 'question_id'
    })
  })
});
