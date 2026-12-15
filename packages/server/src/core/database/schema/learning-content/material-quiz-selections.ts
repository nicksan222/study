import type { QuizAttemptId, QuizChoiceId, QuizQuestionId } from '../../../../api/ids.ts';
import { defineTable, foreignKey, index, integer, primaryKey } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { material_quiz_choices } from './material-quiz-choices.ts';
import { material_quiz_responses } from './material-quiz-responses.ts';
import { choiceQuestionReference } from './shared.ts';

export const material_quiz_selections = defineTable({
  role: 'internal',
  reason: 'Private operational state outside searchable published content'
})(
  'material_quiz_selections',
  {
    attempt_id: integer().$type<QuizAttemptId>().notNull(),
    question_id: integer().$type<QuizQuestionId>().notNull(),
    choice_id: integer().$type<QuizChoiceId>().notNull()
  },
  (t) => [
    primaryKey({ columns: [t.attempt_id, t.question_id, t.choice_id] }),
    foreignKey({
      columns: [t.attempt_id, t.question_id],
      foreignColumns: [material_quiz_responses.attempt_id, material_quiz_responses.question_id]
    })
      .onDelete('cascade')
      .onUpdate('restrict'),
    choiceQuestionReference(t),
    index('material_quiz_selections_choice_fk').on(t.choice_id, t.question_id)
  ]
);

export const materialQuizSelectionsSeeder = defineSeeder(material_quiz_selections, {
  // The choice comes first, so the response answers the question that owns it.
  references: (reference) => ({
    choice: reference.required(
      material_quiz_choices,
      { choice_id: 'id', question_id: 'question_id' },
      { state: 'published' }
    ),
    attempt: reference.required(material_quiz_responses, {
      attempt_id: 'attempt_id',
      question_id: 'question_id'
    })
  })
});
