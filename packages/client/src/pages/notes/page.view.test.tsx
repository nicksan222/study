import { catalogs } from '@study/localization';
import { screen, within } from '@testing-library/react';

import { test } from '#client/test/scenarios.tsx';

test.for(['english', 'italian'] as const)(
  'renders a new draft with the regular notebook layout in %s',
  async (locale, { page, expect }) => {
    const { router } = await page.open('/projects/9007199254740993/notes', { locale });
    const copy = catalogs[locale];

    expect(await screen.findByRole('heading', { name: copy.Notes })).toBeInTheDocument();
    const main = within(screen.getByRole('main'));
    const input = await main.findByRole('textbox', { name: copy.NoteCompose });
    const surface = within(input.closest<HTMLElement>('.writing-surface')!);

    expect(input).toBeVisible();
    expect(input).toHaveAttribute('contenteditable', 'true');
    expect(input).toHaveAttribute('data-placeholder', copy.NoteWritingPlaceholder);
    expect(surface.getByRole('heading', { name: copy.NewNote, level: 1 })).toBeVisible();
    expect(main.queryByRole('button', { name: copy.NoteActions })).not.toBeInTheDocument();
    expect(main.queryByRole('button', { name: copy.NoteSaveNote })).not.toBeInTheDocument();
    expect(router.state.location.search.project).toBe('9007199254740993');
  }
);
