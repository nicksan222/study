import type { MaterialContentInput } from '@study/contracts';
import { expect, test } from 'vite-plus/test';

import { duplicateMaterialItems, materialNoveltyItems } from './generation-novelty.decoder.ts';
import { assertQuestionSpec, assertQuizConfig } from './question-spec.decoder.ts';

type Question = Extract<MaterialContentInput, { kind: 'quiz' }>['questions'][number];

type QuizConfig = Parameters<typeof assertQuizConfig>[0];

const open = { kind: 'open', prompt: 'Q', explanation: 'E', referenceAnswer: 'A' } as const;

const choice = {
  kind: 'single_choice',
  prompt: 'Q',
  explanation: 'E',
  choices: [
    { text: 'A', isCorrect: true },
    { text: 'B', isCorrect: false }
  ]
} as const satisfies Question;

const multiple = { ...choice, kind: 'multiple_choice' } as const satisfies Question;

const threeChoices = {
  ...choice,
  choices: [...choice.choices, { text: 'C', isCorrect: false }]
} satisfies Question;

const blank = { ...open, kind: 'fill_blank', prompt: 'A prime has ____ divisors.' } as const;

const ordering = {
  kind: 'ordering',
  prompt: 'Order',
  explanation: 'E',
  items: [{ text: 'A' }, { text: 'B' }]
} as const satisfies Question;

const matching = {
  kind: 'matching',
  prompt: 'Match',
  explanation: 'Evidence [1]',
  pairs: [
    { term: 'A', definition: 'a' },
    { term: 'B', definition: 'b' }
  ]
} as const satisfies Question;

const statement = {
  kind: 'true_false',
  prompt: 'ATP carries energy.',
  explanation: 'Energy carrier',
  isTrue: true
} as const satisfies Question;

const mixed = {
  questionCount: 2,
  choiceCount: 2,
  questionKind: 'mixed',
  difficulty: 'balanced'
} as const satisfies NonNullable<QuizConfig>;

const only = (questionKind: NonNullable<QuizConfig>['questionKind']) => ({
  ...mixed,
  questionKind
});

const quiz = (...questions: Question[]): MaterialContentInput => ({ kind: 'quiz', questions });

test.each<[string, QuizConfig, MaterialContentInput]>([
  ['mixed kinds', mixed, quiz(open, choice)],
  ['open only', only('open'), quiz(open, open)],
  ['single and multiple choice', only('choice'), quiz(choice, multiple)],
  ['no configuration', undefined, quiz(choice)],
  ['blanks only', only('fill_blank'), quiz(blank, blank)],
  ['a blank in a mixed quiz', mixed, quiz(blank, choice)],
  ['ordering only', only('ordering'), quiz(ordering, ordering)],
  ['matching only', only('matching'), quiz(matching, matching)],
  [
    'statements whatever the choice count',
    { ...only('true_false'), choiceCount: 6 },
    quiz(statement, statement)
  ]
])('a generated quiz satisfies its configuration: %s', (_, config, content) => {
  expect(() => assertQuizConfig(config, content)).not.toThrow();
});

test.each<[string, QuizConfig, MaterialContentInput]>([
  ['too few questions', mixed, quiz(open)],
  [
    'flashcards instead of a quiz',
    mixed,
    { kind: 'flashcards', cards: [{ front: 'Q', back: 'A' }] }
  ],
  ['a choice in an open quiz', only('open'), quiz(open, choice)],
  ['an open question in a choice quiz', only('choice'), quiz(choice, open)],
  ['a different number of options', mixed, quiz(choice, threeChoices)],
  ['an open question among blanks', only('fill_blank'), quiz(blank, open)],
  ['a blank in an open quiz', only('open'), quiz(blank, open)],
  ['a blank in a choice quiz', only('choice'), quiz(blank, choice)],
  ['an open question among orderings', only('ordering'), quiz(ordering, open)],
  ['too few orderings', only('ordering'), quiz(ordering)],
  ['an ordering in a choice quiz', only('choice'), quiz(ordering, choice)],
  ['too few matchings', only('matching'), quiz(matching)],
  ['an open question among matchings', only('matching'), quiz(matching, open)],
  ['a matching in a choice quiz', only('choice'), quiz(matching, choice)],
  ['too few statements', only('true_false'), quiz(statement)],
  ['a choice among statements', only('true_false'), quiz(statement, choice)],
  ['statements in a choice quiz', only('choice'), quiz(statement, statement)]
])('a generated quiz violating its configuration is invalid input: %s', (_, config, content) => {
  expect(() => assertQuizConfig(config, content)).toThrow(
    expect.objectContaining({ kind: 'invalid_input' })
  );
});

test('a captured question specification enforces count and selected kind', () => {
  expect(() => assertQuestionSpec({ count: 1, kind: 'open' }, quiz(open))).not.toThrow();
  expect(() => assertQuestionSpec({ count: 1, kind: 'choice' }, quiz(choice))).not.toThrow();

  for (const [spec, content] of [
    [{ count: 1, kind: 'open' }, quiz(choice)],
    [{ count: 1, kind: 'choice' }, quiz(open)],
    [{ count: 1, kind: 'open' }, quiz(open, open)],
    [{ count: 1, kind: 'choice' }, quiz(statement)],
    [{ count: 1, kind: 'open' }, quiz(statement)]
  ] as const)
    expect(() => assertQuestionSpec(spec, content)).toThrow(
      expect.objectContaining({ kind: 'invalid_input' })
    );
});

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
