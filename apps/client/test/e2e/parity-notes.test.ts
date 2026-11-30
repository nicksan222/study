import { catalogs } from '@study/localization';
import { test } from '@study/testing';

import { seedBiology } from './biology-notebook.ts';

test.browser.use({ aiEnabled: true });

const copy = catalogs.english;

test.browser.stable(
  'Parity notes with content',
  async ({ page, rpc, study, expect, expectScreenshot }) => {
    await page.goto((await seedBiology({ rpc, study })).path);
    const editor = page.getByRole('textbox', { name: copy.NotePageEditor, exact: true });
    const table = editor.getByRole('table');
    const card = page.getByRole('complementary', { name: copy.NoteContextPanel });
    const toggle = page.getByRole('button', { name: copy.NoteActions });
    const generate = card.getByRole('button', { name: copy.PracticeGenerate });

    await expect(table).toBeVisible();
    await toggle.click();
    await expectScreenshot('Main', {
      target: 'viewport',
      ready: () => expect(generate).toBeEnabled()
    });
    await expectScreenshot('Main', {
      target: 'viewport',
      theme: 'light',
      ready: () => expect(generate).toBeEnabled()
    });
    await toggle.click();
    await expect(card).toBeHidden();
    await expectScreenshot('MainTablet', {
      target: 'viewport',
      ready: () => expect(table).toBeVisible()
    });
    await expectScreenshot('MainPhone', {
      target: 'viewport',
      ready: () => expect(editor.getByRole('heading', { name: 'Glycolysis' })).toBeVisible()
    });
    await toggle.click();
    await expectScreenshot('MainDetailsMobile', {
      target: 'viewport',
      ready: () => expect(generate).toBeEnabled()
    });
    await card.press('Escape');
    await expect(card).toBeHidden();
    const drawer = page.getByRole('complementary', { name: copy.SidebarNavigation });

    await page.getByRole('main').getByRole('button', { name: copy.ToggleSidebar }).click();
    await expectScreenshot('NotesDrawer', {
      target: 'viewport',
      ready: () => expect(drawer.getByRole('link', { name: /Enzyme kinetics/ })).toBeVisible()
    });
  }
);

test.browser.stable(
  'Parity notes sidebar search',
  async ({ page, rpc, study, expect, expectScreenshot }) => {
    await page.goto((await seedBiology({ rpc, study })).path);
    const sidebar = page.getByRole('complementary', { name: copy.SidebarNavigation });
    const search = sidebar.getByRole('searchbox');
    const hit = sidebar.getByRole('link', { name: /Cellular respiration/ });

    await search.fill('pyruvate');
    await expectScreenshot('SidebarSearchResults', {
      target: sidebar,
      ready: () => expect(hit.first()).toBeVisible()
    });
    await search.fill('mitocondria');
    const empty = sidebar
      .getByRole('status')
      .filter({ hasText: copy.SearchNoResultsFor.replace('{query}', 'mitocondria') });

    await expectScreenshot('SidebarSearchEmpty', {
      target: sidebar,
      ready: () => expect(empty).toBeVisible()
    });
  }
);

test.browser.stable('Parity notes empty', async ({ page, rpc, expect, expectScreenshot }) => {
  const project = await rpc.runPromise(rpc.client['projects.createProject']({ name: 'Biology' }));
  const note = await rpc.runPromise(
    rpc.client['notes.createUntitledNote']({ project: project.id })
  );

  await page.goto(`/notes/${note.id}?project=${project.id}`);
  const editor = page.getByRole('textbox', { name: copy.NotePageEditor, exact: true });

  await expectScreenshot('NotesEmpty', {
    target: 'viewport',
    ready: () => expect(editor).toHaveText('')
  });
  await expectScreenshot('NotesEmpty', {
    target: 'viewport',
    theme: 'light',
    ready: () => expect(editor).toHaveText('')
  });
  await expectScreenshot('NotesEmptyTablet', {
    target: 'viewport',
    ready: () => expect(editor).toHaveText('')
  });
  await expectScreenshot('NotesEmptyPhone', {
    target: 'viewport',
    ready: () => expect(editor).toHaveText('')
  });
});

test.browser.stable(
  'Parity notes actions',
  async ({ page, rpc, study, expect, expectScreenshot }) => {
    const { noteId, path } = await seedBiology({ rpc, study });
    const text = 'Fermentation regenerates NAD+ when oxygen is missing.';
    const pending = study.notes.capture(text, 'Fermentation');

    await rpc.runPromise(rpc.client['notes.postMessage']({ noteId, text }));
    await pending.naming.called;
    await page.goto(path);
    const card = page.getByRole('complementary', { name: copy.NoteContextPanel });
    const toggle = page.getByRole('button', { name: copy.NoteActions });
    const work = card.getByRole('region', { name: copy.NoteWorkHeading });
    const naming = work.getByText(copy.NoteWorkTitle, { exact: true });
    const table = page.getByRole('textbox', { name: copy.NotePageEditor }).getByRole('table');

    await toggle.click();
    await expectScreenshot('NotesActions', {
      target: 'viewport',
      ready: () => expect(naming).toBeVisible()
    });
    await expectScreenshot('NotesActions', {
      target: 'viewport',
      theme: 'light',
      ready: () => expect(naming).toBeVisible()
    });
    await toggle.click();
    await expect(card).toBeHidden();
    await expectScreenshot('NotesActionsTablet', {
      target: 'viewport',
      ready: () => expect(table).toBeVisible()
    });
    await expectScreenshot('NotesActionsPhone', {
      target: 'viewport',
      ready: () => expect(table).toBeVisible()
    });
    pending.naming.release();
    await toggle.click();
    await expect(work).toBeHidden();
  }
);

test.browser.stable(
  'Parity notes edit source',
  async ({ page, rpc, study, expect, expectScreenshot }) => {
    await page.goto((await seedBiology({ rpc, study })).path);
    const toggle = page.getByRole('button', { name: copy.NoteActions });
    const card = page.getByRole('complementary', { name: copy.NoteContextPanel });

    await toggle.click();
    await card.getByRole('button', { name: copy.NoteHistory }).click();
    await toggle.click();
    await expect(card).toBeVisible();
    const first = page.locator('.chat-message').first();
    const dialog = page.getByRole('dialog', { name: copy.NoteEditNote });
    const source = dialog.getByRole('textbox', { name: copy.NoteEditNote });

    await first.hover();
    await page.getByRole('button', { name: copy.NoteEditNote }).first().click();
    await dialog.getByRole('button', { name: copy.NoteMarkdownSource }).click();
    await source.press('ControlOrMeta+End');
    await source.pressSequentially(
      '\n\n- Investment phase: 2 ATP used\n- Payoff phase: 4 ATP made'
    );
    const unsaved = dialog.getByRole('status').filter({ hasText: copy.NoteEditUnsaved });

    await expectScreenshot('NoteEditSource', {
      target: 'viewport',
      ready: () => expect(unsaved).toBeVisible()
    });
    await source.press('Escape');
    await expect(dialog).toBeHidden();
    await toggle.click();
    await expect(card).toBeHidden();
    await first.hover();
    await page.getByRole('button', { name: copy.NoteEditNote }).first().click();
    await expect(source).toHaveValue(/Payoff phase: 4 ATP made$/);
    await expectScreenshot('NoteEditSourceTablet', {
      target: 'viewport',
      ready: () => expect(unsaved).toBeVisible()
    });
    await expectScreenshot('NoteEditSourcePhone', {
      target: 'viewport',
      ready: () => expect(unsaved).toBeVisible()
    });
    await dialog.getByRole('button', { name: copy.NoteDiscardEdits }).click();
    await expect(dialog).toBeHidden();
  }
);

test.browser.stable(
  'Parity notes item actions',
  async ({ page, rpc, study, expect, expectScreenshot }) => {
    study.notes.connectAccount();
    const project = await rpc.runPromise(rpc.client['projects.createProject']({ name: 'Biology' }));
    const note = await rpc.runPromise(
      rpc.client['notes.createUntitledNote']({ project: project.id })
    );

    await rpc.runPromise(
      rpc.client['notes.renameNote']({ id: note.id, title: 'Cell division lecture' })
    );

    for (const [text, title] of [
      [
        'Mitosis preserves chromosome number and produces two daughter cells.',
        'Mitosis and daughter cells'
      ],
      ['DNA is copied before cell division.', 'DNA replication']
    ] as const) {
      const pending = study.notes.capture(text, title);

      await rpc.runPromise(rpc.client['notes.postMessage']({ noteId: note.id, text }));
      await pending.naming.called;
      pending.naming.release();
    }

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/notes/${note.id}?project=${project.id}`);
    await page.getByRole('button', { name: copy.NoteActions, exact: true }).click();
    await page.getByRole('button', { name: copy.NoteHistory, exact: true }).click();
    const first = page.locator('.chat-message').first();
    const remove = first.getByRole('button', { name: copy.NoteDeleteItem });

    await first.getByRole('heading', { name: 'Mitosis and daughter cells' }).click();
    await first.getByRole('button', { name: copy.NoteItemActions, exact: true }).click();
    await expectScreenshot('NotesItemActionsMobile', {
      target: 'viewport',
      ready: () => expect(remove).toBeVisible()
    });
  }
);

test.browser.stable(
  'Parity notes pages',
  async ({ page, rpc, study, expect, expectScreenshot }) => {
    await page.goto((await seedBiology({ rpc, study })).path);
    const toggle = page.getByRole('button', { name: copy.NoteActions });
    const card = page.getByRole('complementary', { name: copy.NoteContextPanel });

    await toggle.click();
    await card.getByRole('button', { name: copy.NoteHistory }).click();
    const back = page.getByRole('button', { name: copy.NoteBackToEditor });
    const first = page.locator('.chat-message').first();

    await expect(back).toBeVisible();
    await toggle.click();
    await expect(card).toBeVisible();
    await first.getByRole('heading', { name: 'Glycolysis overview' }).hover();

    await expectScreenshot('NotesPages', {
      target: 'viewport',
      ready: () => expect(back).toBeVisible()
    });
    await expectScreenshot('NotesPages', {
      target: 'viewport',
      theme: 'light',
      ready: () => expect(back).toBeVisible()
    });
    await toggle.click();
    await expect(card).toBeHidden();
    await expectScreenshot('NotesPagesTablet', {
      target: 'viewport',
      ready: async () => {
        await first.getByRole('heading', { name: 'Glycolysis overview' }).click();
        await expect(first.getByRole('group', { name: copy.NoteItemActions })).toHaveCSS(
          'opacity',
          '1'
        );
        await expect(back).toBeVisible();
      }
    });
    await expectScreenshot('NotesPagesPhone', {
      target: 'viewport',
      ready: async () => {
        await first.locator('..').blur();
        await back.hover();
        await expect(first.getByRole('group', { name: copy.NoteItemActions })).toHaveCSS(
          'opacity',
          '0'
        );
        await expect(back).toBeVisible();
      }
    });
  }
);

test.browser.stable(
  'Parity notes loading',
  async ({ page, rpc, study, liveReads, expect, expectScreenshot }) => {
    const { path } = await seedBiology({ rpc, study });

    liveReads.withhold('notes.note');
    await page.goto(path);
    const opening = page
      .getByRole('main')
      .getByRole('status')
      .filter({ hasText: copy.NoteOpening.replace('{title}', 'Cellular respiration') });

    await expectScreenshot('NotesLoading', {
      target: 'viewport',
      ready: () => expect(opening).toBeVisible()
    });
    await expectScreenshot('NotesLoading', {
      target: 'viewport',
      theme: 'light',
      ready: () => expect(opening).toBeVisible()
    });
    await expectScreenshot('NotesLoadingTablet', {
      target: 'viewport',
      ready: () => expect(opening).toBeVisible()
    });
    await expectScreenshot('NotesLoadingPhone', {
      target: 'viewport',
      ready: () => expect(opening).toBeVisible()
    });
  }
);

test.browser.stable(
  'Parity notes error',
  async ({ page, rpc, study, failRowReads, expect, expectScreenshot }) => {
    const { projectId, noteId } = await seedBiology(
      { rpc, study },
      'Glycolysis splits one glucose into two pyruvate in the cytoplasm.'
    );
    const sidebar = page.getByRole('complementary', { name: copy.SidebarNavigation });
    const note = sidebar.getByRole('link', { name: /Cellular respiration/ });

    await page.goto(`/projects?project=${projectId}`);
    await expect(note).toBeVisible();
    // The subject's notes are already listed when the note's own row becomes unreadable.
    using _unreadable = failRowReads('notes', noteId);

    await note.click();
    const failed = page.getByRole('heading', { name: copy.NoteOpenErrorTitle });
    const named = page.getByText(copy.NoteOpenErrorBody.replace('{title}', 'Cellular respiration'));

    await expect(named).toBeVisible();
    await expectScreenshot('NotesError', {
      target: 'viewport',
      ready: () => expect(failed).toBeVisible()
    });
    await expectScreenshot('NotesError', {
      target: 'viewport',
      theme: 'light',
      ready: () => expect(failed).toBeVisible()
    });
    await expectScreenshot('NotesErrorTablet', {
      target: 'viewport',
      ready: () => expect(failed).toBeVisible()
    });
    await expectScreenshot('NotesErrorPhone', {
      target: 'viewport',
      ready: () => expect(failed).toBeVisible()
    });
  }
);
