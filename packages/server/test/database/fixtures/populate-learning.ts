import type { FakeModel } from '@nestjs/ai/testing';
import type { MaterialContentInput } from '@study/server/api';

import { LearningService } from '../../../src/learning/learning.service.ts';
import { MaterialRetirementService } from '../../../src/materials/material-retirement.service.ts';
import { MaterialsService } from '../../../src/materials/materials.service.ts';
import { NotesService } from '../../../src/notes/notes.service.ts';
import { PagesService } from '../../../src/pages/pages.service.ts';
import { ProjectsService } from '../../../src/projects/projects.service.ts';
import { createPage } from './population.ts';
import type { World } from './population.ts';

const evidence = 'Glycolysis splits glucose into two pyruvate molecules.';

const quiz = {
  kind: 'quiz',
  questions: [
    {
      kind: 'single_choice',
      prompt: 'Where does glycolysis take place?',
      explanation: 'It runs in the cytoplasm.',
      choices: [
        { text: 'Cytoplasm', isCorrect: true },
        { text: 'Nucleus', isCorrect: false }
      ]
    },
    {
      kind: 'ordering',
      prompt: 'Order the stages of cellular respiration.',
      explanation: 'Glycolysis, then the Krebs cycle, then the electron transport chain.',
      items: [{ text: 'Glycolysis' }, { text: 'Krebs cycle' }, { text: 'Electron transport chain' }]
    },
    {
      kind: 'open',
      prompt: 'Why do cells need ATP?',
      explanation: 'ATP carries usable energy.',
      referenceAnswer: 'ATP powers cellular work.'
    }
  ]
} satisfies MaterialContentInput;

const deck = {
  kind: 'flashcards',
  cards: [
    { front: 'What carries energy in the cell?', back: 'ATP' },
    { front: 'Where is the Krebs cycle?', back: 'In the mitochondrial matrix' }
  ]
} satisfies MaterialContentInput;

const practiceQuestion = (prompt: string): MaterialContentInput => ({
  kind: 'quiz',
  questions: [
    {
      kind: 'single_choice',
      prompt,
      explanation: 'Two pyruvate molecules [1]',
      choices: [
        { text: 'Two pyruvate molecules', isCorrect: true },
        { text: 'One lactose molecule', isCorrect: false }
      ]
    }
  ]
});

/** Answers the plan, candidate and review calls of one generation per content, in any order. */
function generations(contents: MaterialContentInput[]): Parameters<FakeModel['reply']> {
  return contents.flatMap(() =>
    Array.from({ length: 3 }, () => ({ options }: FakeModel['calls'][number]) => {
      const format = options.responseFormat;
      const properties: object =
        format?.type === 'json' && format.schema?.properties ? format.schema.properties : {};

      if ('focus' in properties) return { object: { focus: ['How cells release energy'] } };

      if ('duplicates' in properties) return { object: { duplicates: [] } };

      return { object: contents.shift() };
    })
  );
}

/**
 * A project whose quiz is attempted and graded, whose deck is edited and reviewed, with a running
 * practice session, one material deleted and another pruned of its history.
 */
export async function populateLearning({ app, model, settle }: World): Promise<void> {
  const pages = app.get(PagesService);
  const notes = app.get(NotesService);
  const materials = app.get(MaterialsService);
  const learning = app.get(LearningService);
  const retirement = app.get(MaterialRetirementService);
  const project = await app.get(ProjectsService).create({ name: 'Cell energy' });
  const page = await createPage(app, 'Cell energy', evidence);

  await pages.attachProject({ pageId: page.id, projectId: project.id });
  const note = await notes.create({ project: project.id, title: 'Cell energy notebook' });

  const exam = await materials.create({
    title: 'Respiration quiz',
    projectId: project.id,
    noteId: note.id,
    content: quiz,
    publish: true
  });

  if (exam.version.kind !== 'quiz') throw new Error('expected a quiz');

  const attempt = await learning.startQuiz({ versionId: exam.version.id });

  for (const question of exam.version.content.questions) {
    const ids = { attemptId: attempt.id, questionId: question.id };

    if (question.kind === 'single_choice')
      await learning.answerQuestion({
        ...ids,
        answer: {
          type: 'choice',
          choiceIds: question.choices.filter((choice) => choice.isCorrect).map(({ id }) => id)
        }
      });

    if (question.kind === 'ordering')
      await learning.answerQuestion({
        ...ids,
        answer: { type: 'ordering', itemIds: question.items.map(({ id }) => id) }
      });

    if (question.kind === 'open') {
      model.reply({ object: { verdict: 'correct', feedback: 'Energy for cellular work.' } });
      await learning.answerQuestion({
        ...ids,
        answer: { type: 'open', answer: 'ATP supplies the energy for cellular work.' }
      });
      await settle();
    }
  }

  await learning.finishQuiz({ attemptId: attempt.id });

  const cards = await materials.create({
    title: 'Respiration deck',
    projectId: project.id,
    content: deck,
    publish: true
  });

  if (cards.version.kind !== 'flashcards') throw new Error('expected flashcards');

  await materials.attach({ noteId: note.id, materialId: cards.id });
  const edited = await materials.createVersion({
    materialId: cards.id,
    parents: [cards.version.id],
    operation: 'edit',
    content: {
      kind: 'flashcards',
      cards: cards.version.content.cards.map((card) => ({ ...card, back: `${card.back}.` }))
    },
    publish: true
  });

  if (edited.kind !== 'flashcards') throw new Error('expected flashcards');

  for (const [index, card] of edited.content.cards.entries())
    await learning.reviewCard({
      versionId: edited.id,
      cardId: card.cardId,
      rating: index === 0 ? 'good' : 'again'
    });

  model.reply(
    ...generations([
      practiceQuestion('What does glycolysis produce?'),
      practiceQuestion('Which molecules remain after glucose is split?')
    ])
  );
  await learning.startPractice({
    projectId: project.id,
    inputs: [{ kind: 'page', versionId: page.version!.id }]
  });
  await settle();

  const spare = (title: string) =>
    materials.create({ title, projectId: project.id, content: deck, publish: true });
  const doomed = await spare('Discarded deck');
  const deletion = await retirement.previewDeletion({ materialId: doomed.id });

  await retirement.requestDeletion({ materialId: doomed.id, token: deletion.token });
  await settle();

  const revised = await spare('Revised deck');

  await materials.createVersion({ materialId: revised.id, content: deck, publish: true });
  const scope = { materialId: revised.id, policy: { keepLatest: 1 } };
  const prune = await retirement.previewHistoryPrune(scope);

  await retirement.requestHistoryPrune({
    ...scope,
    operationId: crypto.randomUUID(),
    token: prune.token,
    candidateIds: prune.candidateIds
  });
  await settle();
}
