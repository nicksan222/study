import { asc, eq, getTableColumns } from 'drizzle-orm';

import type { MaterialVersionId } from '../../api/ids.ts';
import type { ContentInput } from '../../api/inputs.ts';
import type { Transaction } from './database.service.ts';
import {
  material_quiz_choices as choices,
  material_quiz_open_answers as answers,
  material_quiz_questions as questions
} from './schema/learning-content.ts';

/** Maps an exact readable content reference to its normalized columns. */
export function contentInputColumns(input: ContentInput) {
  return {
    page_version_id: input.kind === 'page' ? input.versionId : null,
    note_context_id: input.kind === 'note' ? input.contextId : null,
    source_id: input.kind === 'source' ? input.sourceId : null,
    source_revision: input.kind === 'source' ? input.revision : null,
    source_snapshot_id: input.kind === 'source' ? input.snapshotId : null
  };
}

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

export async function quizReferenceAnswers(
  store: Pick<Transaction, 'orm'>,
  versionId: MaterialVersionId
) {
  const rows = await store.orm
    .select({ questionId: answers.question_id, reference: answers.reference_answer })
    .from(answers)
    .innerJoin(questions, eq(questions.id, answers.question_id))
    .where(eq(questions.version_id, versionId))
    .all();

  return new Map(rows.map((row) => [row.questionId, row.reference]));
}
