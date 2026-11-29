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
    const empty = sidebar.getByRole('status').filter({ hasText: copy.SearchNoResults });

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
      ready: () => expect(back).toBeVisible()
    });
    await expectScreenshot('NotesPagesPhone', {
      target: 'viewport',
      ready: () => expect(back).toBeVisible()
    });
  }
);
