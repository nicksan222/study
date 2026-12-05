import type { ContentInput, MaterialVersionId } from '@study/contracts';
import { eq } from 'drizzle-orm';

import type { Transaction } from './database.service.ts';
import {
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

export function quizReferenceAnswers(
  store: Pick<Transaction, 'orm'>,
  versionId: MaterialVersionId
) {
  const rows = store.orm
    .select({ questionId: answers.question_id, reference: answers.reference_answer })
    .from(answers)
    .innerJoin(questions, eq(questions.id, answers.question_id))
    .where(eq(questions.version_id, versionId))
    .all();

  return new Map(rows.map((row) => [row.questionId, row.reference]));
}
