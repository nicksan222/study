import type { AnySQLiteColumn } from '../../schema-builder.ts';
import { foreignKey, text } from '../../schema-builder.ts';
import { material_quiz_attempts } from './material-quiz-attempts.ts';
import { material_quiz_choices } from './material-quiz-choices.ts';
import { material_quiz_questions } from './material-quiz-questions.ts';

/** A composite foreign key that follows its parent's deletion and never re-keys it. */
export function cascadeReference(
  columns: [AnySQLiteColumn, ...AnySQLiteColumn[]],
  foreignColumns: [AnySQLiteColumn, ...AnySQLiteColumn[]]
) {
  return foreignKey({ columns, foreignColumns }).onDelete('cascade').onUpdate('restrict');
}

export function attemptVersionReferences(t: {
  attempt_id: AnySQLiteColumn;
  version_id: AnySQLiteColumn;
  question_id: AnySQLiteColumn;
}) {
  return [
    foreignKey({
      columns: [t.attempt_id, t.version_id],
      foreignColumns: [material_quiz_attempts.id, material_quiz_attempts.version_id]
    })
      .onDelete('cascade')
      .onUpdate('restrict'),
    foreignKey({
      columns: [t.question_id, t.version_id],
      foreignColumns: [material_quiz_questions.id, material_quiz_questions.version_id]
    })
      .onDelete('cascade')
      .onUpdate('restrict')
  ];
}

export function choiceQuestionReference(t: {
  choice_id: AnySQLiteColumn;
  question_id: AnySQLiteColumn;
}) {
  return foreignKey({
    columns: [t.choice_id, t.question_id],
    foreignColumns: [material_quiz_choices.id, material_quiz_choices.question_id]
  })
    .onDelete('cascade')
    .onUpdate('restrict');
}

export function flashcardsKind() {
  return text({ enum: ['flashcards'] })
    .notNull()
    .default('flashcards');
}
