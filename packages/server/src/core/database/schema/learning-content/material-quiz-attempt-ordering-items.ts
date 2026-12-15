import type { QuizAttemptId, QuizOrderingItemId, QuizQuestionId } from '../../../../api/ids.ts';
import { check, defineTable, integer, primaryKey, sql, uniqueIndex } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { material_quiz_attempt_questions } from './material-quiz-attempt-questions.ts';
import { material_quiz_ordering_items } from './material-quiz-ordering-items.ts';
import { cascadeReference } from './shared.ts';

export const material_quiz_attempt_ordering_items = defineTable({
  role: 'internal',
  reason: 'Stable shuffled ordering items for each attempt'
})(
  'material_quiz_attempt_ordering_items',
  {
    attempt_id: integer().$type<QuizAttemptId>().notNull(),
    question_id: integer().$type<QuizQuestionId>().notNull(),
    item_id: integer().$type<QuizOrderingItemId>().notNull(),
    position: integer().$type<bigint>().notNull()
  },
  (t) => [
    primaryKey({ columns: [t.attempt_id, t.item_id] }),
    uniqueIndex('material_quiz_attempt_ordering_items_position').on(
      t.attempt_id,
      t.question_id,
      t.position
    ),
    // Keeps presentation rows scoped to questions selected by the owning attempt.
    cascadeReference(
      [t.attempt_id, t.question_id],
      [material_quiz_attempt_questions.attempt_id, material_quiz_attempt_questions.question_id]
    ),
    cascadeReference(
      [t.item_id, t.question_id],
      [material_quiz_ordering_items.id, material_quiz_ordering_items.question_id]
    ),
    check(
      'material_quiz_attempt_ordering_items_values',
      sql`typeof(position)='integer' AND position >= 0 AND position < 10`
    )
  ]
);

export const materialQuizAttemptOrderingItemsSeeder = defineSeeder(
  material_quiz_attempt_ordering_items,
  {
    // The item comes first, so the attempt presents the question that owns it.
    references: (reference) => ({
      item: reference.required(
        material_quiz_ordering_items,
        { item_id: 'id', question_id: 'question_id' },
        { state: 'published' }
      ),
      attempt: reference.required(material_quiz_attempt_questions, {
        attempt_id: 'attempt_id',
        question_id: 'question_id'
      })
    })
  }
);
