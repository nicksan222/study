import type { MaterialVersionId, QuizQuestionId } from '../../../../api/ids.ts';
import type { MatchingPairs } from '../../../../materials/entities/matching-pair.entity.ts';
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
import { material_quiz_versions } from './material-quiz-versions.ts';

export const material_quiz_questions = defineTable({
  role: 'entity',
  projection: 'feature',
  kind: 'question',
  description: 'Published quiz prompts and choices',
  textColumns: ['prompt']
})(
  'material_quiz_questions',
  {
    id: entityId<QuizQuestionId>(),
    version_id: integer().$type<MaterialVersionId>().notNull(),
    position: integer().$type<bigint>().notNull(),
    kind: text({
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
    prompt: text().notNull(),
    explanation: text().notNull(),
    matching_pairs: text({ mode: 'json' }).$type<MatchingPairs>()
  },
  (t) => [
    foreignKey({ columns: [t.version_id], foreignColumns: [material_quiz_versions.version_id] })
      .onDelete('cascade')
      .onUpdate('restrict'),
    uniqueIndex('material_quiz_questions_position').on(t.version_id, t.position),
    uniqueIndex('material_quiz_questions_version').on(t.id, t.version_id),
    uniqueIndex('material_quiz_questions_kind').on(t.id, t.kind),
    check(
      'material_quiz_questions_values',
      sql`typeof(position) = 'integer' AND typeof(position) = 'integer' AND position >= 0 AND kind IN ('single_choice','multiple_choice','true_false','open','fill_blank','matching','ordering') AND length(trim(prompt)) > 0 AND length(trim(explanation)) > 0 AND ((kind = 'matching' AND matching_pairs IS NOT NULL AND json_valid(matching_pairs) AND json_array_length(matching_pairs) BETWEEN 2 AND 8) OR (kind != 'matching' AND matching_pairs IS NULL)) AND (kind != 'fill_blank' OR (instr(prompt, '_____') = 0 AND length(prompt) - length(replace(prompt, '____', '')) = 4))`
    )
  ]
);

export const materialQuizQuestionsSeeder = defineSeeder(material_quiz_questions, {
  references: (reference) => ({
    version: reference.required(material_quiz_versions, { version_id: 'version_id' })
  }),
  // A published quiz needs a complete question; its choices complete it in turn.
  completes: [
    {
      reference: 'version',
      state: 'published',
      rows: [{ kind: 'single_choice' }, { kind: 'ordering' }]
    }
  ]
});
