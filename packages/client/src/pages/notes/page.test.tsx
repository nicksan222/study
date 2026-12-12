import { catalogs } from '@study/localization';
import { screen, within } from '@testing-library/react';

import { test } from '#client/test/scenarios.tsx';

test.for(['english', 'italian'] as const)(
  'opens the note starter in the selected project in %s',
  async (locale, { page, expect }) => {
    const { router } = await page.open('/projects/9007199254740993/notes', { locale });

    const t = catalogs[locale];
    const main = within(await screen.findByRole('main'));

    expect(await main.findByRole('heading', { name: t.Notes })).toBeVisible();
    expect(router.state.location.search.project).toBe('9007199254740993');
    const editor = await main.findByRole('textbox', { name: t.NoteCompose });

    expect(editor).toBeVisible();
    expect(editor).toHaveAttribute('contenteditable', 'true');
    expect(main.queryByRole('button', { name: t.NoteSaveNote })).not.toBeInTheDocument();
  }
);
