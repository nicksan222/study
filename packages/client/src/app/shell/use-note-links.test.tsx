import { noteIdSchema, projectIdSchema } from '@study/server/api';
import { createEvent, fireEvent, screen, waitFor } from '@testing-library/react';
import { vi } from 'vite-plus/test';

import { test } from '#client/test/scenarios.tsx';

test.beforeEach(async ({ moduleMocks }) => {
  moduleMocks.use(
    vi.doMock('#client/pages/notes/page.view.tsx', () => ({
      PageView: () => (
        <a href="/note/9007199254740993#cells" target="_blank" rel="noreferrer">
          Linked note
        </a>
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

test('follows a link written inside a note in the same window', async ({ page, expect }) => {
  const { router } = await page.open('/notes');

  fireEvent.click(await screen.findByRole('link', { name: 'Linked note' }));

  await waitFor(() => expect(router.state.location.pathname).toBe('/notes/9007199254740993'));
});

test.for(['ctrlKey', 'metaKey', 'shiftKey', 'altKey'])(
  'leaves a click with %s to the browser',
  async (modifier, { page, expect }) => {
    await page.open('/notes');
    const link = await screen.findByRole('link', { name: 'Linked note' });
    const click = createEvent.click(link, { [modifier]: true });

    fireEvent(link, click);

    expect(click.defaultPrevented).toBe(false);
  }
);
