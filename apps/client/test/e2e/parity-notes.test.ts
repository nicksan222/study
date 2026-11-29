import { plainBlock } from '@study/contracts';
import type { NoteId } from '@study/contracts';
import { catalogs } from '@study/localization';
import { test } from '@study/testing';

test.browser.use({ aiEnabled: true });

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

const sections = [
  [
    'Glycolysis splits one glucose into two pyruvate in the cytoplasm. It does not need oxygen and nets two ATP and two NADH.',
    'Glycolysis overview'
  ],
  [
    'Aerobic respiration yields roughly 30–32 ATP per glucose once the electron transport chain is counted.',
    'ATP yield'
  ],
  ['Why does the yield differ between textbooks? Check the shuttle systems.', 'Open question']
] as const;

const extracted = {
  extractor: null,
  extractorVersion: 1,
  provider: null,
  durationMs: null,
  pageCount: null,
  refiners: [],
  waitingFor: [],
  corrected: false,
  omissions: []
};

/** Seeds the boards' Biology notes; the last one carries named sections and a linked lecture. */
async function seedBiology({ rpc, study }: Pick<test.browser.Context, 'rpc' | 'study'>) {
  study.notes.connectAccount();
  const project = await rpc.runPromise(rpc.client['projects.createProject']({ name: 'Biology' }));
  let opened: { id: NoteId } | undefined;

  for (const [title, text] of biology) {
    const note = await rpc.runPromise(
      rpc.client['notes.createUntitledNote']({
        project: project.id,
        initialMessage: { text, notebookBody: true }
      })
    );

    await rpc.runPromise(rpc.client['notes.renameNote']({ id: note.id, title }));
    opened = note;
  }

  if (!opened) throw new Error('Biology has no notes');

  for (const [text, title] of sections) {
    const pending = study.notes.capture(text, title);

    await rpc.runPromise(rpc.client['notes.postMessage']({ noteId: opened.id, text }));
    await pending.naming.called;
    pending.naming.release();
  }

  await rpc.runPromise(
    rpc.client['pages.create']({
      createKey: crypto.randomUUID(),
      projectId: project.id,
      noteId: opened.id,
      title: 'Lecture 7.pdf',
      document: {
        blocks: [
          plainBlock('paragraph', 'Glycolysis, the Krebs cycle and the electron transport chain.', {
            type: 'authored'
          })
        ],
        meta: extracted
      },
      inputs: [],
      citations: []
    })
  );

  return `/notes/${opened.id}?project=${project.id}`;
}

test.browser.stable(
  'Parity notes with content',
  async ({ page, rpc, study, expect, expectScreenshot }) => {
    await page.goto(await seedBiology({ rpc, study }));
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
    await page.goto(await seedBiology({ rpc, study }));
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
    await page.goto(await seedBiology({ rpc, study }));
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
