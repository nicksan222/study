import { catalogs } from '@study/localization';
import { screen, waitFor, within } from '@testing-library/react';

import { test } from '#client/test/scenarios.tsx';

test('redirects Home to the note starter with the selected project', async ({
  page,
  rpc,
  expect
}) => {
  rpc.given({ 'projects.find': null });
  const { router } = await page.open('/home?project=9007199254740993');

  await waitFor(() => expect(router.state.location.pathname).toBe('/notes'));
  expect(router.state.location.search.project).toBe('9007199254740993');
});

test.for(['english', 'italian'] as const)(
  'opens an editable note draft immediately in %s',
  async (locale, { page, expect }) => {
    await page.open('/notes', { locale });
    const t = catalogs[locale];

    const editor = await screen.findByRole('textbox', { name: t.NoteCompose });

    expect(editor).toBeVisible();
    expect(editor).toHaveAttribute('contenteditable', 'true');
    const main = within(screen.getByRole('main'));

    expect(main.queryByRole('button', { name: t.NoteSaveNote })).not.toBeInTheDocument();
  }
);
