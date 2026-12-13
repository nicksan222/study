/** @file Counts logical history body columns without claiming physical SQLite reclamation. */

import type { Transaction } from '#core/database/database.service';
import { inArray } from '#core/database/index';
import * as s from '#core/database/index';

import type { MaterialVersionId } from '../../api/ids.ts';

function utf8Bytes(value: string | null) {
  return value === null ? 0n : BigInt(Buffer.byteLength(value));
}

/** Counts feature-owned UTF-8 text bytes before history retention scrubs the bodies. */
export async function historyBodyBytes(tx: Transaction, ids: readonly MaterialVersionId[]) {
  const { material_quiz_questions: questions } = s;
  const selectedQuestions = inArray(questions.version_id, ids);
  const questionIds = tx.orm.select({ id: questions.id }).from(questions).where(selectedQuestions);
  let total = 0n;

  for (const v of await tx.orm
    .select({
      instruction: s.material_versions.instruction,
      language: s.material_versions.language
    })
    .from(s.material_versions)
    .where(inArray(s.material_versions.id, ids))
    .all())
    total += utf8Bytes(v.instruction) + utf8Bytes(v.language);

  for (const c of await tx.orm
    .select({ front: s.material_flashcard_entries.front, back: s.material_flashcard_entries.back })
    .from(s.material_flashcard_entries)
    .where(inArray(s.material_flashcard_entries.version_id, ids))
    .all())
    total += utf8Bytes(c.front) + utf8Bytes(c.back);

  for (const q of await tx.orm
    .select({ prompt: questions.prompt, explanation: questions.explanation })
    .from(questions)
    .where(selectedQuestions)
    .all())
    total += utf8Bytes(q.prompt) + utf8Bytes(q.explanation);

  for (const table of [s.material_quiz_choices, s.material_quiz_ordering_items]) {
    for (const row of await tx.orm
      .select({ text: table.text })
      .from(table)
      .where(inArray(table.question_id, questionIds))
      .all())
      total += utf8Bytes(row.text);
  }

  for (const row of await tx.orm
    .select({ answer: s.material_quiz_open_answers.reference_answer })
    .from(s.material_quiz_open_answers)
    .where(inArray(s.material_quiz_open_answers.question_id, questionIds))
    .all())
    total += utf8Bytes(row.answer);

  return total;
}
