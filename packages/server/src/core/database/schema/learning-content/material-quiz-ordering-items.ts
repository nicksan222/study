import type { QuizOrderingItemId, QuizQuestionId } from '../../../../api/ids.ts';
import {
  check,
  defineTable,
  foreignKey,
  integer,
  sql,
  text,
  uniqueIndex
} from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { material_quiz_questions } from './material-quiz-questions.ts';

export const material_quiz_ordering_items = defineTable({
  role: 'contributes',
  entity: 'question'
})(
  'material_quiz_ordering_items',
  {
    id: integer().$type<QuizOrderingItemId>().primaryKey(),
    question_id: integer().$type<QuizQuestionId>().notNull(),
    question_kind: text({ enum: ['ordering'] })
      .notNull()
      .default('ordering'),
    position: integer().$type<bigint>().notNull(),
    text: text().notNull()
  },
  (t) => [
    foreignKey({
      columns: [t.question_id, t.question_kind],
      foreignColumns: [material_quiz_questions.id, material_quiz_questions.kind]
    })
      .onDelete('cascade')
      .onUpdate('restrict'),
    uniqueIndex('material_quiz_ordering_items_question').on(t.id, t.question_id),
    uniqueIndex('material_quiz_ordering_items_position').on(t.question_id, t.position),
    uniqueIndex('material_quiz_ordering_items_text').on(t.question_id, t.text),
    check(
      'material_quiz_ordering_items_values',
      sql`id > 0 AND question_kind='ordering' AND typeof(position)='integer' AND position >= 0 AND position < 10 AND length(trim(text))>0`
    )
  ]
);

export const materialQuizOrderingItemsSeeder = defineSeeder(material_quiz_ordering_items, {
  references: (reference) => ({
    question: reference.required(
      material_quiz_questions,
      {
        question_id: 'id',
        question_kind: 'kind'
      },
      { values: { kind: 'ordering' } }
    )
  }),
  // A published ordering question arranges at least two items.
  completes: [{ reference: 'question', state: 'published', rows: [{}, {}] }]
});
