import type { QuizQuestionId } from '../../../../api/ids.ts';
import { check, defineTable, foreignKey, integer, sql, text } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { material_quiz_questions } from './material-quiz-questions.ts';

export const material_quiz_open_answers = defineTable({ role: 'contributes', entity: 'question' })(
  'material_quiz_open_answers',
  {
    question_id: integer().$type<QuizQuestionId>().primaryKey(),
    kind: text({ enum: ['open', 'fill_blank'] })
      .notNull()
      .default('open'),
    reference_answer: text().notNull()
  },
  (t) => [
    foreignKey({
      columns: [t.question_id, t.kind],
      foreignColumns: [material_quiz_questions.id, material_quiz_questions.kind]
    })
      .onDelete('cascade')
      .onUpdate('restrict'),
    check(
      'material_quiz_open_answers_values',
      sql`kind IN ('open','fill_blank') AND length(trim(reference_answer)) > 0`
    )
  ]
);

export const materialQuizOpenAnswersSeeder = defineSeeder(material_quiz_open_answers, {
  references: (reference) => ({
    question: reference.required(
      material_quiz_questions,
      { question_id: 'id', kind: 'kind' },
      { values: { kind: 'open' } }
    )
  }),
  values: () => ({ reference_answer: 'Answer' })
});
