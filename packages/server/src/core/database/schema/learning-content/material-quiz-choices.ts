import type { QuizChoiceId, QuizQuestionId } from '../../../../api/ids.ts';
import { sqliteBoolean } from '../../column-types.ts';
import { entityId } from '../../columns.ts';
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

export const material_quiz_choices = defineTable({ role: 'contributes', entity: 'question' })(
  'material_quiz_choices',
  {
    id: entityId<QuizChoiceId>(),
    question_id: integer().$type<QuizQuestionId>().notNull(),
    question_kind: text({ enum: ['single_choice', 'multiple_choice', 'true_false'] }).notNull(),
    position: integer().$type<bigint>().notNull(),
    text: text().notNull(),
    is_correct: sqliteBoolean().notNull().default(false)
  },
  (t) => [
    foreignKey({
      columns: [t.question_id, t.question_kind],
      foreignColumns: [material_quiz_questions.id, material_quiz_questions.kind]
    })
      .onDelete('cascade')
      .onUpdate('restrict'),
    uniqueIndex('material_quiz_choices_position').on(t.question_id, t.position),
    uniqueIndex('material_quiz_choices_question').on(t.id, t.question_id),
    check(
      'material_quiz_choices_values',
      sql`question_kind IN ('single_choice','multiple_choice','true_false') AND typeof(position) = 'integer' AND position >= 0 AND length(trim(text)) > 0 AND is_correct IN (0,1)`
    )
  ]
);

export const materialQuizChoicesSeeder = defineSeeder(material_quiz_choices, {
  references: (reference) => ({
    question: reference.required(
      material_quiz_questions,
      {
        question_id: 'id',
        question_kind: 'kind'
      },
      { values: { kind: 'single_choice' } }
    )
  }),
  values: () => ({ text: 'Choice' }),
  // A published single-choice question has exactly one correct choice among several.
  completes: [
    {
      reference: 'question',
      state: 'published',
      rows: [{ is_correct: true }, { is_correct: false }]
    }
  ]
});
