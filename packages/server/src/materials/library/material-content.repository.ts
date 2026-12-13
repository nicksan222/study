/** @file Persists canonical quiz and flashcard bodies for learning versions. */

import { Injectable } from '@nestjs/common';

import type { Transaction } from '#core/database/database.service';
import { and, eq } from '#core/database/index';
import * as s from '#core/database/index';

import { identifyMatchingPair } from '../../api/ids.ts';
import { quizOrderingItemIdSchema } from '../../api/ids.ts';
import type { MaterialVersionId } from '../../api/ids.ts';
import type { MaterialContentInput } from '../entities/material-content.entity.ts';
import * as featureErrors from '../errors.ts';

/** Persist version-owned content bodies inside the caller transaction. */
@Injectable()
export class MaterialContentRepository {
  async insertContent(
    tx: Transaction,
    version: typeof s.material_versions.$inferSelect,
    content: MaterialContentInput
  ) {
    switch (content.kind) {
      case 'quiz':
        await this.insertQuiz(tx, version, content);
        break;
      case 'flashcards':
        await this.insertFlashcards(tx, version, content);
        break;
    }
  }

  /** Allocate independent matching identities when persisting canonical question definitions. */
  private async insertQuiz(
    tx: Transaction,
    version: typeof s.material_versions.$inferSelect,
    c: Extract<MaterialContentInput, { kind: 'quiz' }>
  ) {
    const db = tx.orm,
      id = version.id;

    await db
      .insert(s.material_quiz_versions)
      .values({
        version_id: id
      })
      .run();

    for (const [i, q] of c.questions.entries()) {
      const row = await db
        .insert(s.material_quiz_questions)
        .values({
          version_id: id,
          position: BigInt(i),
          kind: q.kind,
          prompt: q.prompt,
          explanation: q.explanation,
          matching_pairs: q.kind === 'matching' ? q.pairs.map(identifyMatchingPair) : null
        })
        .returning()
        .get();

      if (q.kind === 'ordering')
        await db
          .insert(s.material_quiz_ordering_items)
          .values(
            q.items.map((item, position) => ({
              id: quizOrderingItemIdSchema.parse(
                crypto.getRandomValues(new BigUint64Array(1))[0]! & 0x7fffffffffffffffn || 1n
              ),
              question_id: row.id,
              position: BigInt(position),
              text: item.text
            }))
          )
          .run();
      else if ('referenceAnswer' in q)
        await db
          .insert(s.material_quiz_open_answers)
          .values({
            question_id: row.id,
            kind: q.kind,
            reference_answer: q.referenceAnswer
          })
          .run();
      else if (q.kind === 'true_false' || 'choices' in q) {
        const choices =
          q.kind === 'true_false'
            ? [
                { text: 'true', isCorrect: q.isTrue },
                { text: 'false', isCorrect: !q.isTrue }
              ]
            : q.choices;

        await db
          .insert(s.material_quiz_choices)
          .values(
            choices.map((choice, position) => ({
              question_id: row.id,
              question_kind: q.kind,
              position: BigInt(position),
              text: choice.text,
              is_correct: choice.isCorrect
            }))
          )
          .run();
      }
    }
  }

  private async insertFlashcards(
    tx: Transaction,
    version: typeof s.material_versions.$inferSelect,
    c: Extract<MaterialContentInput, { kind: 'flashcards' }>
  ) {
    const db = tx.orm,
      id = version.id;

    await db
      .insert(s.material_flashcard_versions)
      .values({
        version_id: id,
        material_id: version.material_id
      })
      .run();

    for (const [i, card] of c.cards.entries()) {
      let cardId = card.cardId;

      if (cardId !== undefined) {
        if (
          !(await db
            .select()
            .from(s.material_card_identities)
            .where(
              and(
                eq(s.material_card_identities.id, cardId),
                eq(s.material_card_identities.material_id, version.material_id)
              )
            )
            .get())
        )
          throw featureErrors.invalidInput('Card identity belongs to another material');
      } else
        cardId = (
          await db
            .insert(s.material_card_identities)
            .values({
              material_id: version.material_id
            })
            .returning()
            .get()
        ).id;

      await db
        .insert(s.material_flashcard_entries)
        .values({
          version_id: id,
          material_id: version.material_id,
          card_id: cardId,
          position: BigInt(i),
          front: card.front,
          back: card.back
        })
        .run();
    }
  }

  /** Removes dependent content while retaining the version identity and its ownership guards. */
  async removeContent(tx: Transaction, id: MaterialVersionId) {
    const db = tx.orm;

    await db
      .delete(s.material_evidence_citations)
      .where(eq(s.material_evidence_citations.version_id, id))
      .run();
    await db
      .delete(s.material_evidence_inputs)
      .where(eq(s.material_evidence_inputs.version_id, id))
      .run();

    for (const q of await db
      .select()
      .from(s.material_quiz_questions)
      .where(eq(s.material_quiz_questions.version_id, id))
      .all()) {
      await db
        .delete(s.material_quiz_ordering_items)
        .where(eq(s.material_quiz_ordering_items.question_id, q.id))
        .run();
      await db
        .delete(s.material_quiz_choices)
        .where(eq(s.material_quiz_choices.question_id, q.id))
        .run();
      await db
        .delete(s.material_quiz_open_answers)
        .where(eq(s.material_quiz_open_answers.question_id, q.id))
        .run();
    }

    await db
      .delete(s.material_quiz_questions)
      .where(eq(s.material_quiz_questions.version_id, id))
      .run();
    await db
      .delete(s.material_flashcard_entries)
      .where(eq(s.material_flashcard_entries.version_id, id))
      .run();

    for (const table of [s.material_quiz_versions, s.material_flashcard_versions])
      await db.delete(table).where(eq(table.version_id, id)).run();
  }
}
