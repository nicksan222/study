import { noteIdSchema, projectIdSchema } from '@study/server/api';
import { screen, waitFor } from '@testing-library/react';
import { vi } from 'vite-plus/test';

import { test } from '#client/test/scenarios.tsx';

test.beforeEach(async ({ moduleMocks }) => {
  moduleMocks.use(
    vi.doMock('#client/pages/notes/page.view.tsx', () => ({
      PageView: ({ id }: { id?: bigint }) => (
        <div data-testid="note-route">{id === undefined ? 'starter' : String(id)}</div>
      )
    }))
  );
});

test.beforeEach(({ rpc }) => {
  rpc.given({
    'notes.get': {
      id: noteIdSchema.parse(9007199254740993n),
      projectIds: [projectIdSchema.parse(9007199254740995n)],
      title: 'Cell division',
      titleSource: 'user',
      archivedAt: null,
      createdAt: 1n,
      updatedAt: 1n
    }
  });
});

test('parses a note path without losing precision and keeps the subject search', async ({
  page,
  expect
}) => {
  const { router } = await page.open('/projects/9007199254740995/notes/9007199254740993');

  expect(await screen.findByTestId('note-route')).toHaveTextContent('9007199254740993');
  const match = router.state.matches.find((item) => item.routeId === '/notes/$noteId');

  expect(match?.params.noteId).toBe(9007199254740993n);
  expect(router.state.location.search.project).toBe('9007199254740995');
});

test('keeps the starter at the notes index', async ({ page, expect }) => {
  await page.open('/notes');
  expect(await screen.findByTestId('note-route')).toHaveTextContent('starter');
});

test('opens a note from the address that note text stores', async ({ page, expect }) => {
  const { router } = await page.open('/note/9007199254740993');

  await waitFor(() =>
    expect(router.history.location.pathname).toBe(
      '/projects/9007199254740995/notes/9007199254740993'
    )
  );
});

test.for(['0', '-1', '1.5', 'text', '9223372036854775808'])(
  'rejects an invalid note path identity %s',
  async (identity, { page, expect }) => {
    const { router } = await page.open('/notes/' + identity);

    await waitFor(() => expect(router.state.location.pathname).toBe('/notes'));
    expect(await screen.findByTestId('note-route')).toHaveTextContent('starter');
  }
);

test('canonicalizes an unscoped note URL to its authoritative subject', async ({
  page,
  expect
}) => {
  const { router } = await page.open('/notes/9007199254740993');

  expect(await screen.findByTestId('note-route')).toHaveTextContent('9007199254740993');
  await waitFor(() =>
    expect(router.history.location.pathname).toBe(
      '/projects/9007199254740995/notes/9007199254740993'
    )
  );
});

test('corrects a foreign subject prefix instead of exposing a mismatched note', async ({
  page,
  expect
}) => {
  const { router } = await page.open('/projects/2/notes/9007199254740993');

  expect(await screen.findByTestId('note-route')).toHaveTextContent('9007199254740993');
  await waitFor(() =>
    expect(router.history.location.pathname).toBe(
      '/projects/9007199254740995/notes/9007199254740993'
    )
  );
});
