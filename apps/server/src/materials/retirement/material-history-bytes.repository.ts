/** @file Counts logical history body columns without claiming physical SQLite reclamation. */

import type { MaterialVersionId } from '@study/contracts';

import type { Transaction } from '../../core/database/database.service.ts';
import { inArray, eq } from '../../core/database/index.ts';
import * as s from '../../core/database/index.ts';

/** Includes ordering step text in logical history-retention byte accounting. */
function quizPayloads(tx: Transaction, ids: readonly MaterialVersionId[]) {
  const payloads: (string | null)[] = [];

  for (const q of tx.orm
    .select()
    .from(s.material_quiz_questions)
    .where(inArray(s.material_quiz_questions.version_id, [...ids]))
    .all()) {
    payloads.push(q.prompt, q.explanation);

    for (const item of tx.orm
      .select()
      .from(s.material_quiz_ordering_items)
      .where(eq(s.material_quiz_ordering_items.question_id, q.id))
      .all())
      payloads.push(item.text);

    for (const c of tx.orm
      .select()
      .from(s.material_quiz_choices)
      .where(eq(s.material_quiz_choices.question_id, q.id))
      .all())
      payloads.push(c.text);

    payloads.push(
      tx.orm
        .select()
        .from(s.material_quiz_open_answers)
        .where(eq(s.material_quiz_open_answers.question_id, q.id))
        .get()?.reference_answer ?? null
    );
  }

  return payloads;
}

/** Counts feature-owned UTF-8 text bytes before history retention scrubs the bodies. */
export function historyBodyBytes(tx: Transaction, ids: readonly MaterialVersionId[]) {
  const payloads: (string | null)[] = [];
  const versions = tx.orm
    .select()
    .from(s.material_versions)
    .where(inArray(s.material_versions.id, [...ids]))
    .all();

  for (const v of versions) payloads.push(v.instruction, v.language);

  for (const c of tx.orm
    .select()
    .from(s.material_flashcard_entries)
    .where(inArray(s.material_flashcard_entries.version_id, [...ids]))
    .all())
    payloads.push(c.front, c.back);

  payloads.push(...quizPayloads(tx, ids));

  return payloads.reduce<bigint>(
    (total, value) => total + BigInt(value === null ? 0 : Buffer.byteLength(value)),
    0n
  );
}
