import { expect, test } from 'vite-plus/test';

import type { MaterialContentInput } from '../entities/material-content.entity.ts';
import { QuizRequestCheck } from './question-spec.decoder.ts';

type Question = Extract<MaterialContentInput, { kind: 'quiz' }>['questions'][number];

type QuizConfig = ConstructorParameters<typeof QuizRequestCheck>[0]['quizConfig'];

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
  expect(() => new QuizRequestCheck({ quizConfig: config }).accept(content)).not.toThrow();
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
  expect(() => new QuizRequestCheck({ quizConfig: config }).accept(content)).toThrow(
    expect.objectContaining({ kind: 'invalid_input' })
  );
});

test('a captured question specification enforces count and selected kind', () => {
  expect(() =>
    new QuizRequestCheck({ questionSpec: { count: 1, kind: 'open' } }).accept(quiz(open))
  ).not.toThrow();
  expect(() =>
    new QuizRequestCheck({ questionSpec: { count: 1, kind: 'choice' } }).accept(quiz(choice))
  ).not.toThrow();

  for (const [spec, content] of [
    [{ count: 1, kind: 'open' }, quiz(choice)],
    [{ count: 1, kind: 'choice' }, quiz(open)],
    [{ count: 1, kind: 'open' }, quiz(open, open)],
    [{ count: 1, kind: 'choice' }, quiz(statement)],
    [{ count: 1, kind: 'open' }, quiz(statement)]
  ] as const)
    expect(() => new QuizRequestCheck({ questionSpec: spec }).accept(content)).toThrow(
      expect.objectContaining({ kind: 'invalid_input' })
    );
});
