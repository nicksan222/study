import { asc, eq, getTableColumns } from 'drizzle-orm';

import type { MaterialVersionId } from '../../api/ids.ts';
import type { Transaction } from './database.service.ts';
import {
  material_quiz_choices as choices,
  material_quiz_open_answers as answers,
  material_quiz_questions as questions
} from './schema.ts';

/** Reads the authored choices of a version in their order within each question. */
export async function quizVersionChoices(tx: Transaction, versionId: MaterialVersionId) {
  return tx.orm
    .select(getTableColumns(choices))
    .from(choices)
    .innerJoin(questions, eq(questions.id, choices.question_id))
    .where(eq(questions.version_id, versionId))
    .orderBy(asc(choices.question_id), asc(choices.position))
    .all();
}

/** Reads the reference answer of each open question of a version. */
export async function quizReferenceAnswers(tx: Transaction, versionId: MaterialVersionId) {
  const rows = await tx.orm
    .select({ questionId: answers.question_id, reference: answers.reference_answer })
    .from(answers)
    .innerJoin(questions, eq(questions.id, answers.question_id))
    .where(eq(questions.version_id, versionId))
    .all();

  return new Map(rows.map((row) => [row.questionId, row.reference]));
}
