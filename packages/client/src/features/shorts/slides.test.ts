import type { Short } from '@study/server/api';
import { expect, test } from 'vite-plus/test';

import { requestFixture, shortFixture, singleShorts } from '#client/test/shorts-library.ts';

import { playOrderOf, requestSlides, shortSlides } from './slides.ts';

const slides = (shorts: readonly Short[]) => shortSlides(shorts).map(({ id }) => id);

test('asks about the first of every three shorts watched', () => {
  expect(slides(singleShorts(1, 7))).toEqual([
    'short-1',
    'short-2',
    'short-3',
    'question-1',
    'short-4',
    'short-5',
    'short-6',
    'question-4',
    'short-7'
  ]);
});

test('asks about the parts of one request in the order they play', () => {
  expect(slides(singleShorts(1, 3).toReversed())).toEqual([
    'short-3',
    'short-2',
    'short-1',
    'question-3'
  ]);
});

test.for([
  { change: 'newer shorts', first: 7, last: 14 },
  { change: 'an earlier page', first: 1, last: 12 }
])('keeps the slides already in the feed as they are after $change', ({ first, last }) => {
  const shown = slides(singleShorts(7, 12));
  const later = slides(singleShorts(first, last));
  const start = later.indexOf('short-7');

  expect(shown).toContain('question-7');
  expect(later.slice(start, start + shown.length)).toEqual(shown);
});

test('does not move a question when another short of its three is drawn', () => {
  const [first, second, third] = singleShorts(1, 3);
  const waiting = { ...second!, durationMs: null };

  expect(slides([first!, waiting, third!])).toEqual(slides([first!, second!, third!]));
});

test('asks nothing about a short that has no video to watch', () => {
  const [first, ...rest] = singleShorts(1, 3);

  expect(slides([{ ...first!, durationMs: null }, ...rest])).not.toContain('question-1');
});

test('turns a newest first page into requests, each with its parts in order', () => {
  const page = [
    shortFixture(5, { requestId: 'later' }),
    shortFixture(4, { requestId: 'later' }),
    shortFixture(3, { requestId: 'earlier' }),
    shortFixture(2, { requestId: 'earlier' })
  ];

  expect(playOrderOf(page).map(({ id }) => id)).toEqual([3n, 2n, 5n, 4n]);
});

test('puts requests oldest first, until their shorts are there', () => {
  const requests = [
    requestFixture({ id: 'newest', createdAt: 3n }),
    requestFixture({ id: 'arrived', createdAt: 2n }),
    requestFixture({ id: 'oldest', createdAt: 1n })
  ];
  const shorts = [shortFixture(1, { requestId: 'arrived' })];

  expect(requestSlides(requests, shorts).map(({ id }) => id)).toEqual([
    'request-oldest',
    'request-newest'
  ]);
});
