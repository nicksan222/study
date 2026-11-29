import { catalogs } from '@study/localization';
import { test } from '@study/testing';

const copy = catalogs.english;

const respiration = [
  '## Lecture 7: from glucose to ATP',
  '### Glycolysis',
  'Happens in the **cytoplasm** and needs *no oxygen*. Keep `netATP` in the summary.',
  '- Investment phase: 2 ATP spent\n- Payoff phase: 4 ATP and 2 NADH made',
  '1. Glucose is phosphorylated\n2. It is split into two G3P\n3. Each G3P becomes pyruvate',
  '> Net yield of glycolysis: 2 ATP and 2 NADH per glucose.',
  '### Where each stage happens',
  '[Lecture reference](https://example.invalid/lecture-7)',
  '| Stage | Location | ATP made |\n| --- | --- | --- |\n' +
    '| Glycolysis | Cytoplasm | 2 |\n| Krebs cycle | Mitochondrial matrix | 2 |\n' +
    '| Electron transport chain | Inner membrane | 26 to 28 |'
].join('\n\n');

const biology = [
  ['Membrane transport', 'Passive vs active transport'],
  ['Enzyme kinetics', 'Km is the substrate level at half of Vmax.'],
  ['Lecture 7: Krebs cycle', 'Acetyl-CoA enters the cycle in the mitochondrial matrix.'],
  ['Cellular respiration', respiration]
] as const;

async function seedBiology({ rpc }: Pick<test.browser.Context, 'rpc'>) {
  const project = await rpc.runPromise(rpc.client['projects.createProject']({ name: 'Biology' }));
  let opened = '';

  for (const [title, text] of biology) {
    const note = await rpc.runPromise(
      rpc.client['notes.createUntitledNote']({
        project: project.id,
        initialMessage: { text, notebookBody: true }
      })
    );

    await rpc.runPromise(rpc.client['notes.renameNote']({ id: note.id, title }));
    opened = String(note.id);
  }

  return `/notes/${opened}?project=${project.id}`;
}

test.browser.stable(
  'Parity notes with content',
  async ({ page, rpc, expect, expectScreenshot }) => {
    await page.goto(await seedBiology({ rpc }));
    const editor = page.getByRole('textbox', { name: copy.NotePageEditor, exact: true });
    const table = editor.getByRole('table');
    const card = page.getByRole('complementary', { name: copy.NoteContextPanel });
    const toggle = page.getByRole('button', { name: copy.NoteActions });

    await expect(table).toBeVisible();
    await toggle.click();
    await expectScreenshot('Main', { target: 'viewport', ready: () => expect(card).toBeVisible() });
    await expectScreenshot('Main', {
      target: 'viewport',
      theme: 'light',
      ready: () => expect(card).toBeVisible()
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
      ready: () => expect(card).toBeVisible()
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

test.browser.stable('Parity notes pages', async ({ page, rpc, expect, expectScreenshot }) => {
  await page.goto(await seedBiology({ rpc }));
  await page.getByRole('button', { name: copy.NoteActions }).click();
  await page.getByRole('button', { name: copy.NoteHistory }).click();
  const back = page.getByRole('button', { name: copy.NoteBackToEditor });

  await expectScreenshot('NotesPages', {
    target: 'viewport',
    ready: () => expect(back).toBeVisible()
  });
  await expectScreenshot('NotesPages', {
    target: 'viewport',
    theme: 'light',
    ready: () => expect(back).toBeVisible()
  });
  await expectScreenshot('NotesPagesTablet', {
    target: 'viewport',
    ready: () => expect(back).toBeVisible()
  });
  await expectScreenshot('NotesPagesPhone', {
    target: 'viewport',
    ready: () => expect(back).toBeVisible()
  });
});
