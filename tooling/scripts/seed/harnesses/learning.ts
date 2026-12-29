import { identifyMatchingPair } from '@study/server/api';
import { quizOrderingItemIdSchema } from '@study/server/api';
import { materialContentInputSchema } from '@study/server/api';
import type { MaterialContentInput } from '@study/server/api';
import { eq } from '@study/server/testing/seed';
import {
  materials,
  material_versions,
  project_materials,
  material_flashcard_versions,
  material_card_identities,
  material_flashcard_entries,
  material_quiz_versions,
  material_quiz_questions,
  material_quiz_choices,
  material_quiz_ordering_items,
  material_quiz_open_answers
} from '@study/server/testing/seed';

import type { MaterialFixture, QuizAttempt, ReviewSession } from '../types.ts';
import type { ProjectHarness } from './scope.ts';
import { createAttempt, createReviews } from './study-history.ts';

type Content = MaterialContentInput;

type Version = typeof material_versions.$inferSelect;

function seedCards(
  { db }: ProjectHarness,
  content: Extract<Content, { kind: 'flashcards' }>,
  version: Version
) {
  db.insert(material_flashcard_versions)
    .values({ version_id: version.id, material_id: version.material_id })
    .run();

  for (const [position, { front, back }] of content.cards.entries()) {
    const card = db
      .insert(material_card_identities)
      .values({ material_id: version.material_id })
      .returning()
      .get();

    db.insert(material_flashcard_entries)
      .values({
        version_id: version.id,
        material_id: version.material_id,
        card_id: card.id,
        position: BigInt(position),
        front,
        back
      })
      .run();
  }
}

/** Seed canonical quiz content with fresh independent identities for matching terms and definitions. */
function seedQuiz(
  { db }: ProjectHarness,
  content: Extract<Content, { kind: 'quiz' }>,
  version: Version
) {
  db.insert(material_quiz_versions).values({ version_id: version.id }).run();

  for (const [position, value] of content.questions.entries()) {
    const matchingPairs = value.kind === 'matching' ? value.pairs.map(identifyMatchingPair) : null;

    const question = db
      .insert(material_quiz_questions)
      .values({
        version_id: version.id,
        position: BigInt(position),
        kind: value.kind,
        prompt: value.prompt,
        explanation: value.explanation,
        matching_pairs: matchingPairs
      })
      .returning()
      .get();

    if (value.kind === 'ordering') {
      db.insert(material_quiz_ordering_items)
        .values(
          value.items.map((item, position) => ({
            id: quizOrderingItemIdSchema.parse(
              new DataView(crypto.getRandomValues(new Uint8Array(8)).buffer).getBigUint64(0) &
                0x7fffffffffffffffn || 1n
            ),
            question_id: question.id,
            position: BigInt(position),
            text: item.text
          }))
        )
        .run();
    } else if ('referenceAnswer' in value) {
      db.insert(material_quiz_open_answers)
        .values({
          question_id: question.id,
          kind: value.kind,
          reference_answer: value.referenceAnswer
        })
        .run();
    } else if (value.kind === 'true_false' || 'choices' in value) {
      for (const [index, option] of (value.kind === 'true_false'
        ? [
            { text: 'true', isCorrect: value.isTrue },
            { text: 'false', isCorrect: !value.isTrue }
          ]
        : value.choices
      ).entries()) {
        db.insert(material_quiz_choices)
          .values({
            question_id: question.id,
            question_kind: value.kind,
            position: BigInt(index),
            text: option.text,
            is_correct: option.isCorrect
          })
          .run();
      }
    }
  }
}

function createMaterial(scope: ProjectHarness, fixture: MaterialFixture) {
  const { db, projectId, time } = scope;
  const content = materialContentInputSchema.parse(fixture.content);
  const material = db
    .insert(materials)
    .values({
      kind: content.kind,
      title: fixture.title,
      created_at: time,
      updated_at: time
    })
    .returning()
    .get();
  const version = db
    .insert(material_versions)
    .values({
      material_id: material.id,
      kind: content.kind,
      number: 1n,
      created_at: time
    })
    .returning()
    .get();

  switch (content.kind) {
    case 'flashcards':
      seedCards(scope, content, version);
      break;
    case 'quiz':
      seedQuiz(scope, content, version);
      break;
  }

  db.update(material_versions)
    .set({ status: 'published', published_at: time })
    .where(eq(material_versions.id, version.id))
    .run();
  db.insert(project_materials).values({ project_id: projectId, material_id: material.id }).run();
  scope.summary.materials++;

  return { id: material.id, projectId, version };
}

export function createQuiz(
  project: ProjectHarness,
  title: string,
  questions: readonly Extract<Content, { kind: 'quiz' }>['questions'][number][],
  attempts: readonly QuizAttempt[] = []
) {
  const { version, ...quiz } = createMaterial(project, {
    title,
    content: { kind: 'quiz', questions: [...questions] }
  });

  for (const attempt of attempts) createAttempt(project, version.id, attempt);

  return quiz;
}

export function createFlashcards(
  project: ProjectHarness,
  title: string,
  cards: readonly (readonly [string, string])[],
  reviews: readonly ReviewSession[] = []
) {
  const { version, ...deck } = createMaterial(project, {
    title,
    content: { kind: 'flashcards', cards: cards.map(([front, back]) => ({ front, back })) }
  });

  createReviews(project, version, reviews);

  return deck;
}
