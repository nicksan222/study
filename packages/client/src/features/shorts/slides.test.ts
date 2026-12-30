import type { Short, ShortId } from '@study/server/api';
import { expect, test } from 'vite-plus/test';

import { feedSlides } from './slides.ts';

const short = (id: number, change: Partial<Short> = {}): Short => ({
  id: BigInt(id) as ShortId,
  requestId: 'request-1',
  topic: 'Tides',
  title: `Tides ${id}`,
  inputs: [],
  style: 'storybook',
  language: 'english',
  part: 1,
  parts: 1,
  leftOut: 0,
  status: 'ready',
  errorKind: null,
  transcript: 'The Moon pulls the sea.',
  question: { question: 'What pulls the sea?', options: ['The Moon', 'The wind'], answer: 1 },
  durationMs: 24_000,
  bytes: 2_000_000,
  voiced: false,
  createdAt: 1n,
  ...change
});

const slides = (...shorts: readonly Short[]) => feedSlides([], shorts).map(({ id }) => id);

const newestFirst = (newest: number, oldest: number) =>
  Array.from({ length: newest - oldest + 1 }, (_, index) => short(newest - index));

test('asks about the first of every three shorts watched', () => {
  expect(slides(...newestFirst(6, 1))).toEqual([
    'short-6',
    'short-5',
    'short-4',
    'question-6',
    'short-3',
    'short-2',
    'short-1',
    'question-3'
  ]);
});

test.for([
  { change: 'a newer short', newest: 13, oldest: 7 },
  { change: 'several newer shorts', newest: 17, oldest: 7 },
  { change: 'an older page', newest: 12, oldest: 1 }
])('keeps the slides already in the feed as they are after $change', ({ newest, oldest }) => {
  const shown = slides(...newestFirst(12, 7));
  const later = slides(...newestFirst(newest, oldest));
  const start = later.indexOf('short-12');

  expect(shown).toContain('question-12');
  expect(later.slice(start, start + shown.length)).toEqual(shown);
});

test('does not move a question when another short of its three is drawn', () => {
  const [third, second, first] = newestFirst(3, 1);
  const undrawn = { status: 'rendering', durationMs: null, bytes: null } as const;

  expect(slides({ ...third!, ...undrawn }, second!, first!)).not.toContain('question-2');
  expect(slides(third!, { ...second!, ...undrawn }, first!)).toContain('question-3');
  expect(slides({ ...third!, status: 'rendering' }, second!, first!)).toContain('question-3');
});

test('asks about the next one when a short has no question', () => {
  const [third, second, first] = newestFirst(3, 1);

  expect(slides({ ...third!, question: null }, second!, first!)).toContain('question-2');
});
