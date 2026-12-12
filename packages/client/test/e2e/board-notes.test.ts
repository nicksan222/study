import { catalogs } from '@study/localization';

import { seedBiology } from './biology-notebook.ts';
import { test } from './harness/index.ts';

test.use({ aiEnabled: true });

const copy = catalogs.english;

test('Board notes with content', async ({
  page,
  rpc,
  study,
  expect,
  expectScreenshot,
  setDevice,
  setTheme
}) => {
  await page.goto((await seedBiology({ rpc, study })).path);
  const editor = page.getByRole('textbox', { name: copy.NotePageEditor, exact: true });
  const table = editor.getByRole('table');
  const card = page.getByRole('complementary', { name: copy.NoteContextPanel });
  const toggle = page.getByRole('button', { name: copy.NoteActions });
  const generate = card.getByRole('button', { name: copy.PracticeGenerate });

  await expect(table).toBeVisible();
  await toggle.click();
  await expectScreenshot('main', {
    ready: () => expect(generate).toBeEnabled()
  });
  await setTheme('light');
  await expectScreenshot('main', {
    ready: () => expect(generate).toBeEnabled()
  });
  await setTheme('dark');
  await toggle.click();
  await expect(card).toBeHidden();
  await setDevice('tablet');
  await expectScreenshot('main', {
    ready: () => expect(table).toBeVisible()
  });
  await setDevice('phone');
  await expectScreenshot('main', {
    ready: () => expect(editor.getByRole('heading', { name: 'Glycolysis' })).toBeVisible()
  });
  await toggle.click();
  await expectScreenshot('details', {
    ready: () => expect(generate).toBeEnabled()
  });
  await card.press('Escape');
  await expect(card).toBeHidden();
  const drawer = page.getByRole('complementary', { name: copy.SidebarNavigation });

  await page.getByRole('main').getByRole('button', { name: copy.ToggleSidebar }).click();
  await expectScreenshot('drawer', {
    ready: () => expect(drawer.getByRole('link', { name: /Enzyme kinetics/ })).toBeVisible()
  });
});

test('Board notes sidebar search', async ({ page, rpc, study, expect, expectScreenshot }) => {
  await page.goto((await seedBiology({ rpc, study })).path);
  const sidebar = page.getByRole('complementary', { name: copy.SidebarNavigation });
  const search = sidebar.getByRole('searchbox');
  const hit = sidebar.getByRole('link', { name: /Cellular respiration/ });

  await search.fill('pyruvate');
  await expectScreenshot('sidebar-search-results', {
    ready: () => expect(hit.first()).toBeVisible()
  });
  await search.fill('mitocondria');
  const empty = sidebar
    .getByRole('status')
    .filter({ hasText: copy.SearchNoResultsFor.replace('{query}', 'mitocondria') });

  await expectScreenshot('sidebar-search-empty', {
    ready: () => expect(empty).toBeVisible()
  });
});

test('Board notes empty', async ({ page, rpc, expect, expectScreenshot, setDevice, setTheme }) => {
  const project = await rpc.client.projects.create({ name: 'Biology' });
  const note = await rpc.client.notes.createUntitledNote({ project: project.id });

  await page.goto(`/projects/${project.id}/notes/${note.id}`);
  const editor = page.getByRole('textbox', { name: copy.NotePageEditor, exact: true });

  await expectScreenshot('empty', {
    ready: () => expect(editor).toHaveText('')
  });
  await setTheme('light');
  await expectScreenshot('empty', {
    ready: () => expect(editor).toHaveText('')
  });
  await setTheme('dark');
  await setDevice('tablet');
  await expectScreenshot('empty', {
    ready: () => expect(editor).toHaveText('')
  });
  await setDevice('phone');
  await expectScreenshot('empty', {
    ready: () => expect(editor).toHaveText('')
  });
});

test('Board notes actions', async ({
  page,
  rpc,
  study,
  expect,
  expectScreenshot,
  setDevice,
  setTheme
}) => {
  const { noteId, path } = await seedBiology({ rpc, study });
  const text = 'Fermentation regenerates NAD+ when oxygen is missing.';
  const pending = study.notes.capture(text, 'Fermentation');

  await rpc.client.notes.postMessage({ noteId, text });
  await pending.naming.called;
  await page.goto(path);
  const card = page.getByRole('complementary', { name: copy.NoteContextPanel });
  const toggle = page.getByRole('button', { name: copy.NoteActions });
  const work = card.getByRole('region', { name: copy.NoteWorkHeading });
  const naming = work.getByText(copy.NoteWorkTitle, { exact: true });
  const table = page.getByRole('textbox', { name: copy.NotePageEditor }).getByRole('table');

  await toggle.click();
  await expectScreenshot('actions', {
    ready: () => expect(naming).toBeVisible()
  });
  await setTheme('light');
  await expectScreenshot('actions', {
    ready: () => expect(naming).toBeVisible()
  });
  await setTheme('dark');
  await toggle.click();
  await expect(card).toBeHidden();
  await setDevice('tablet');
  await expectScreenshot('actions', {
    ready: () => expect(table).toBeVisible()
  });
  await setDevice('phone');
  await expectScreenshot('actions', {
    ready: () => expect(table).toBeVisible()
  });
  pending.naming.release();
  await toggle.click();
  await expect(work).toBeHidden();
});

test('Board notes edit source', async ({
  page,
  rpc,
  study,
  expect,
  expectScreenshot,
  setDevice
}) => {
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
  await source.pressSequentially('\n\n- Investment phase: 2 ATP used\n- Payoff phase: 4 ATP made');
  const unsaved = dialog.getByRole('status').filter({ hasText: copy.NoteEditUnsaved });

  await expectScreenshot('edit-source', {
    ready: () => expect(unsaved).toBeVisible()
  });
  await source.press('Escape');
  await expect(dialog).toBeHidden();
  await toggle.click();
  await expect(card).toBeHidden();
  await first.hover();
  await page.getByRole('button', { name: copy.NoteEditNote }).first().click();
  await expect(source).toHaveValue(/Payoff phase: 4 ATP made$/);
  await setDevice('tablet');
  await expectScreenshot('edit-source', {
    ready: () => expect(unsaved).toBeVisible()
  });
  await setDevice('phone');
  await expectScreenshot('edit-source', {
    ready: () => expect(unsaved).toBeVisible()
  });
  await dialog.getByRole('button', { name: copy.NoteDiscardEdits }).click();
  await expect(dialog).toBeHidden();
});

test('Board notes item actions', async ({
  page,
  rpc,
  study,
  expect,
  expectScreenshot,
  setDevice
}) => {
  await study.notes.connect();
  const project = await rpc.client.projects.create({ name: 'Biology' });
  const note = await rpc.client.notes.createUntitledNote({ project: project.id });

  await rpc.client.notes.rename({ id: note.id, title: 'Cell division lecture' });

  for (const [text, title] of [
    [
      'Mitosis preserves chromosome number and produces two daughter cells.',
      'Mitosis and daughter cells'
    ],
    ['DNA is copied before cell division.', 'DNA replication']
  ] as const) {
    const pending = study.notes.capture(text, title);

    await rpc.client.notes.postMessage({ noteId: note.id, text });
    await pending.naming.called;
    pending.naming.release();
  }

  await setDevice('phone');
  await page.goto(`/projects/${project.id}/notes/${note.id}`);
  await page.getByRole('button', { name: copy.NoteActions, exact: true }).click();
  await page.getByRole('button', { name: copy.NoteHistory, exact: true }).click();
  const first = page.locator('.chat-message').first();
  const remove = first.getByRole('button', { name: copy.NoteDeleteItem });

  await first.getByRole('heading', { name: 'Mitosis and daughter cells' }).click();
  await first.getByRole('button', { name: copy.NoteItemActions, exact: true }).click();
  await expectScreenshot('item-actions', {
    ready: () => expect(remove).toBeVisible()
  });
});

test('Board notes pages', async ({
  page,
  rpc,
  study,
  expect,
  expectScreenshot,
  setDevice,
  setTheme
}) => {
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

  await expectScreenshot('pages', {
    ready: () => expect(back).toBeVisible()
  });
  await setTheme('light');
  await expectScreenshot('pages', {
    ready: () => expect(back).toBeVisible()
  });
  await setTheme('dark');
  await toggle.click();
  await expect(card).toBeHidden();
  await setDevice('tablet');
  await expectScreenshot('pages', {
    ready: async () => {
      await first.getByRole('heading', { name: 'Glycolysis overview' }).click();
      await expect(first.getByRole('group', { name: copy.NoteItemActions })).toHaveCSS(
        'opacity',
        '1'
      );
      await expect(back).toBeVisible();
    }
  });
  await setDevice('phone');
  await expectScreenshot('pages', {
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
});

test('Board notes loading', async ({
  page,
  rpc,
  study,
  liveReads,
  expect,
  expectScreenshot,
  setDevice,
  setTheme
}) => {
  const { path } = await seedBiology({ rpc, study });

  liveReads.withhold('notes.get');
  await page.goto(path);
  const opening = page
    .getByRole('main')
    .getByRole('status')
    .filter({ hasText: copy.NoteOpening.replace('{title}', 'Cellular respiration') });

  await expectScreenshot('loading', {
    ready: () => expect(opening).toBeVisible()
  });
  await setTheme('light');
  await expectScreenshot('loading', {
    ready: () => expect(opening).toBeVisible()
  });
  await setTheme('dark');
  await setDevice('tablet');
  await expectScreenshot('loading', {
    ready: () => expect(opening).toBeVisible()
  });
  await setDevice('phone');
  await expectScreenshot('loading', {
    ready: () => expect(opening).toBeVisible()
  });
});

test('Board notes error', async ({
  page,
  rpc,
  study,
  failRowReads,
  liveReads,
  expect,
  expectScreenshot,
  setDevice,
  setTheme
}) => {
  const { projectId, noteId } = await seedBiology(
    { rpc, study },
    'Glycolysis splits one glucose into two pyruvate in the cytoplasm.'
  );
  const sidebar = page.getByRole('complementary', { name: copy.SidebarNavigation });
  const note = sidebar.getByRole('link', { name: /Cellular respiration/ });
  const summaries = liveReads.withhold('notes.noteSummaries');

  await page.goto(`/projects/${projectId}`);
  await expect(note).toBeVisible();
  await summaries.requested;
  // The subject's notes are already listed when the note's own row becomes unreadable.
  await using _unreadable = await failRowReads('notes', noteId);

  await note.click();
  const failed = page.getByRole('heading', { name: copy.NoteOpenErrorTitle });
  const named = page.getByText(copy.NoteOpenErrorBody.replace('{title}', 'Cellular respiration'));

  await expect(named).toBeVisible();
  await expect(sidebar.getByRole('link', { name: /Enzyme kinetics/ })).toBeVisible();
  await expectScreenshot('error', {
    ready: () => expect(failed).toBeVisible()
  });
  await setTheme('light');
  await expectScreenshot('error', {
    ready: () => expect(failed).toBeVisible()
  });
  await setTheme('dark');
  await setDevice('tablet');
  await expectScreenshot('error', {
    ready: () => expect(failed).toBeVisible()
  });
  await setDevice('phone');
  await expectScreenshot('error', {
    ready: () => expect(failed).toBeVisible()
  });
  summaries.release();
});
