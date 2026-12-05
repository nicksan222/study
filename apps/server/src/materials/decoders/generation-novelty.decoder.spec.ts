import { expect, test } from 'vite-plus/test';

import type { MaterialContentInput } from '../entities/material-content.entity.ts';
import { duplicateMaterialItems, materialNoveltyItems } from './generation-novelty.decoder.ts';

type Question = Extract<MaterialContentInput, { kind: 'quiz' }>['questions'][number];

const open = { kind: 'open', prompt: 'Q', explanation: 'E', referenceAnswer: 'A' } as const;

const ordering = {
  kind: 'ordering',
  prompt: 'Order',
  explanation: 'E',
  items: [{ text: 'A' }, { text: 'B' }]
} as const satisfies Question;

const quiz = (...questions: Question[]): MaterialContentInput => ({ kind: 'quiz', questions });

test('repeated questions are found across history and within a quiz despite citations and typography', () => {
  const content = quiz(
    { ...open, prompt: 'What is ATP? [1]', explanation: 'Evidence [1]', referenceAnswer: 'Energy' },
    { ...open, prompt: 'What powers cells?', explanation: 'Evidence [1]', referenceAnswer: 'ATP' },
    {
      ...open,
      prompt: 'What powers cells?! [2]',
      explanation: 'Evidence [2]',
      referenceAnswer: 'ATP'
    }
  );

  expect(
    duplicateMaterialItems(content, [{ prompt: 'Ｗｈａｔ is ATP?! [12]', key: 'What is ATP' }])
  ).toEqual([0, 2]);
});

test('reordered ordering data repeats, but a generic prompt with different content does not', () => {
  const stages = { ...ordering, prompt: 'Order the stages', explanation: 'Evidence [1]' };
  const content = quiz(
    { ...stages, items: [{ text: 'Sowing' }, { text: 'Harvest' }] },
    { ...stages, items: [{ text: 'Winter' }, { text: 'Spring' }] },
    { ...stages, prompt: 'Order the stages [2]', items: [{ text: 'Harvest' }, { text: 'Sowing' }] }
  );

  expect(duplicateMaterialItems(content, [])).toEqual([2]);
});

test('flashcards compare their learning prompt and keep distinct prompts', () => {
  const cards: MaterialContentInput = {
    kind: 'flashcards',
    cards: [
      { front: 'ATP [1]', back: 'Energy molecule' },
      { front: '  ATP? [2]', back: 'Changed explanation' },
      { front: 'ADP [1]', back: 'Another molecule' }
    ]
  };

  expect(duplicateMaterialItems(cards, [])).toEqual([1]);
  expect(materialNoveltyItems(cards).map(({ prompt }) => prompt)).toEqual([
    'ATP [1]',
    '  ATP? [2]',
    'ADP [1]'
  ]);
});

test('different mathematical relations are not duplicates', () => {
  const fronts = [
    ['Solve x + 2 = 4', '2'],
    ['Solve x - 2 = 4', '6'],
    ['When is x > 2?', 'A relation'],
    ['When is x < 2?', 'Another relation'],
    ['Evaluate 5!', '120'],
    ['Evaluate 5', '5'],
    ['Define f(x)', 'A function'],
    ['Define f′(x)', 'A derivative'],
    ['When is x != 2?', 'Not equal'],
    ['When is x = 2?', 'Equal'],
    ['Define F(x)', 'A different function from f(x)']
  ] as const;

  expect(
    duplicateMaterialItems(
      { kind: 'flashcards', cards: fronts.map(([front, back]) => ({ front, back })) },
      []
    )
  ).toEqual([]);
});
