import { catalogs } from '@study/localization';
import type { Short, ShortId, ShortRequest } from '@study/server/api';
import { screen, within } from '@testing-library/react';

import { test } from '#client/test/scenarios.tsx';

const request: ShortRequest = {
  id: 'request-1',
  topic: 'The Moon',
  inputs: [],
  style: 'storybook',
  status: 'failed',
  errorKind: 'rate_limited',
  createdAt: 1n
};

const short = (id: bigint): Short => ({
  ...request,
  id: id as ShortId,
  requestId: request.id,
  title: `Tides ${id}`,
  language: 'english',
  part: Number(id),
  parts: 3,
  status: 'ready',
  errorKind: null,
  transcript: 'The Moon pulls the sea.',
  question: { question: `What pulls tide ${id}?`, options: ['The Moon', 'The wind'], answer: 1 },
  durationMs: 24_000,
  bytes: 2_000_000,
  voiced: false,
  seen: false
});

test('shows the space shorts take and asks about the first of every three', async ({
  page,
  rpc,
  expect
}) => {
  rpc.given({
    'shorts.list': { items: [short(1n), short(2n), short(3n)], next: null },
    'shorts.storage': { count: 3, bytes: 6_000_000 },
    'shorts.poster': new Uint8Array(),
    'shorts.video': new Uint8Array()
  });

  await page.open('/practice/shorts');
  const main = within(await screen.findByRole('main'));

  expect(await main.findByText('What pulls tide 1?')).toBeInTheDocument();
  expect(main.queryByText('What pulls tide 2?')).toBeNull();
  expect(main.getByText('3 shorts, 6 MB')).toBeVisible();
});

test('keeps a failed request in the feed with a way to try again', async ({
  page,
  rpc,
  expect
}) => {
  rpc.given({
    'shorts.requests': [request]
  });

  await page.open('/practice/shorts');
  const main = within(await screen.findByRole('main'));

  expect(await main.findByText(catalogs.english.ShortsWritingFailed)).toBeVisible();
  expect(main.getByRole('button', { name: catalogs.english.Retry })).toBeEnabled();
  expect(main.getByRole('button', { name: catalogs.english.ShortsDiscard })).toBeEnabled();
});
