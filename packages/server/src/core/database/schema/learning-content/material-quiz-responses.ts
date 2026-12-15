import type { MaterialVersionId, QuizAttemptId, QuizQuestionId } from '../../../../api/ids.ts';
import {
  check,
  defineTable,
  foreignKey,
  index,
  integer,
  primaryKey,
  real,
  sql,
  text
} from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { material_quiz_attempts } from './material-quiz-attempts.ts';
import { material_quiz_questions } from './material-quiz-questions.ts';
import { attemptVersionReferences } from './shared.ts';

export const material_quiz_responses = defineTable({
  role: 'internal',
  reason: 'Private operational state outside searchable published content'
})(
  'material_quiz_responses',
  {
    attempt_id: integer().$type<QuizAttemptId>().notNull(),
    version_id: integer().$type<MaterialVersionId>().notNull(),
    question_id: integer().$type<QuizQuestionId>().notNull(),
    question_kind: text({
      enum: [
        'true_false',
        'single_choice',
        'multiple_choice',
        'open',
        'fill_blank',
        'ordering',
        'matching'
      ]
    }).notNull(),
    answer: text(),
    score: real(),
    feedback: text()
  },
  (t) => [
    primaryKey({ columns: [t.attempt_id, t.question_id] }),
    ...attemptVersionReferences(t),
    foreignKey({
      columns: [t.question_id, t.question_kind],
      foreignColumns: [material_quiz_questions.id, material_quiz_questions.kind]
    })
      .onDelete('cascade')
      .onUpdate('restrict'),
    index('material_quiz_responses_question_version_fk').on(t.question_id, t.version_id),
    index('material_quiz_responses_question_kind_fk').on(t.question_id, t.question_kind),
    check(
      'material_quiz_responses_values',
      sql`question_kind IN ('single_choice','multiple_choice','true_false','open','fill_blank','matching','ordering') AND (score IS NULL OR score BETWEEN 0 AND 1) AND ((question_kind IN ('open','fill_blank','ordering') AND answer IS NOT NULL AND length(trim(answer)) > 0) OR (question_kind = 'matching' AND answer IS NOT NULL AND CASE WHEN json_valid(answer) THEN json_array_length(answer) ELSE 0 END BETWEEN 2 AND 8) OR (question_kind IN ('single_choice','multiple_choice','true_false') AND answer IS NULL))`
    )
  ]
);

export const materialQuizResponsesSeeder = defineSeeder(material_quiz_responses, {
  references: (reference) => ({
    attempt: reference.required(material_quiz_attempts, {
      attempt_id: 'id',
      version_id: 'version_id'
    }),
    question: reference.required(
      material_quiz_questions,
      { question_id: 'id', version_id: 'version_id', question_kind: 'kind' },
      // A choice response carries no answer text; its selections answer it.
      { state: 'published', values: { kind: 'single_choice' } }
    )
  })
});
