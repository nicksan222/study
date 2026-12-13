import { catalogs } from '@study/localization';
import { plainBlock } from '@study/server/api';
import type { MaterialContentInput } from '@study/server/api';

import { materialFormats } from './fixtures/material-formats.ts';
import { test } from './harness/index.ts';
import type { BrowserFixtures } from './harness/index.ts';

const copy = catalogs.english;

const notes = [
  ['Membrane transport', 'Passive vs active transport'],
  ['Enzyme kinetics', 'Km is the substrate level at half of Vmax.'],
  ['Lecture 7: Krebs cycle', 'Acetyl-CoA enters the cycle in the mitochondrial matrix.'],
  ['Cellular respiration', 'Glycolysis splits one glucose into two pyruvate.']
] as const;

async function seedBiology({ rpc }: Pick<BrowserFixtures, 'rpc'>) {
  const project = await rpc.client.projects.create({ name: 'Biology' });

  for (const [title, text] of notes) {
    const note = await rpc.client.notes.createUntitledNote({
      project: project.id,
      initialMessage: { text, notebookBody: true }
    });

    await rpc.client.notes.rename({ id: note.id, title });
  }

  await rpc.client.pages.create({
    createKey: crypto.randomUUID(),
    projectId: project.id,
    title: 'Cell division study notes',
    document: {
      blocks: [plainBlock('paragraph', 'Mitosis makes two cells.', { type: 'authored' })],
      meta: {
        extractor: null,
        extractorVersion: 1,
        provider: null,
        durationMs: null,
        pageCount: null,
        refiners: [],
        waitingFor: [],
        corrected: false,
        omissions: []
      }
    },
    inputs: [],
    citations: []
  });

  for (const [name, format] of [
    ['Lecture 8 slides.pptx', materialFormats.pptx],
    ['Lecture 7.pdf', materialFormats.pdf]
  ] as const)
    await rpc.client.sources.create({
      projectId: project.id,
      name,
      bytes: await Bun.file(format.path).bytes()
    });

  for (const [title, content] of [
    [
      'Key concepts · flashcards',
      { kind: 'flashcards', cards: [{ front: 'ATP', back: 'Energy' }] }
    ],
    [
      'Membrane transport · flashcards',
      { kind: 'flashcards', cards: [{ front: 'Osmosis', back: 'Water moves' }] }
    ],
    [
      'Glycolysis · quiz',
      {
        kind: 'quiz',
        questions: [
          {
            kind: 'true_false',
            prompt: 'Glycolysis needs oxygen.',
            isTrue: false,
            explanation: 'It runs in the cytoplasm without oxygen.'
          }
        ]
      }
    ]
  ] satisfies [string, MaterialContentInput][]) {
    const material = await rpc.client.materials.create({ projectId: project.id, title, content });

    if (content.kind === 'quiz') {
      const attempt = await rpc.client.learning.startQuiz({ versionId: material.version.id });
      const [question] = attempt.questions;

      if (question?.kind === 'true_false')
        await rpc.client.learning.answerQuestion({
          attemptId: attempt.id,
          questionId: question.id,
          answer: {
            type: 'choice',
            choiceIds: question.choices.filter((c) => c.text === 'true').map((c) => c.id)
          }
        });

      await rpc.client.learning.finishQuiz({ attemptId: attempt.id });
    }
  }

  return project;
}

test('Board subjects none yet', async ({ page, expect, expectScreenshot, setDevice, setTheme }) => {
  await page.goto('/projects');
  const heading = page.getByRole('heading', { name: copy.SubjectsEmptyTitle });

  await expectScreenshot('subjects-empty', {
    ready: () => expect(heading).toBeVisible()
  });
  await setTheme('light');
  await expectScreenshot('subjects-empty', {
    ready: () => expect(heading).toBeVisible()
  });
  await setTheme('dark');
  await setDevice('tablet');
  await expectScreenshot('subjects-empty', {
    ready: () => expect(heading).toBeVisible()
  });
  await setDevice('phone');
  await expectScreenshot('subjects-empty', {
    ready: () => expect(heading).toBeVisible()
  });
});

test('Board subject overview', async ({
  page,
  rpc,
  expect,
  expectScreenshot,
  setDevice,
  setTheme
}) => {
  const project = await seedBiology({ rpc });

  await page.goto(`/projects/${project.id}`);
  const main = page.getByRole('main');
  const last = main.getByRole('link', { name: /Key concepts/ });

  await expectScreenshot('subject-overview', {
    ready: () => expect(last).toBeVisible()
  });
  await setTheme('light');
  await expectScreenshot('subject-overview', {
    ready: () => expect(last).toBeVisible()
  });
  await setTheme('dark');
  await setDevice('tablet');
  await expectScreenshot('subject-overview', {
    ready: () => expect(last).toBeVisible()
  });
  await setDevice('phone');
  await expectScreenshot('subject-overview', {
    ready: () => expect(main.getByRole('link', { name: /Cellular respiration/ })).toBeVisible()
  });

  await main.getByRole('button', { name: copy.SubjectDetails }).click();
  const details = page.getByRole('dialog', { name: copy.SubjectDetails });

  await expectScreenshot('subject-overview-details', {
    ready: () => expect(details.getByRole('link', { name: /Glycolysis/ })).toBeVisible()
  });
});

test('Board subject new dialog', async ({
  page,
  rpc,
  expect,
  expectScreenshot,
  setDevice,
  setTheme
}) => {
  const project = await seedBiology({ rpc });

  await page.goto(`/projects/${project.id}`);
  const sidebar = page.getByRole('complementary', { name: copy.SidebarNavigation });

  await sidebar.getByRole('button', { name: copy.NewProject }).click();
  const create = page.getByRole('dialog', { name: copy.NewProject });

  await create.getByRole('textbox', { name: copy.ProjectName }).fill('Organic chemistry');
  await expectScreenshot('dialog-new-subject', {
    ready: () => expect(create).toBeVisible()
  });
  await setTheme('light');
  await expectScreenshot('dialog-new-subject', {
    ready: () => expect(create).toBeVisible()
  });
  await setTheme('dark');
  await setDevice('phone');
  await expectScreenshot('dialog-new-subject', {
    ready: () => expect(create).toBeVisible()
  });
});

test('Board subject icon dialog', async ({
  page,
  rpc,
  expect,
  expectScreenshot,
  setDevice,
  setTheme
}) => {
  const project = await seedBiology({ rpc });

  await page.goto(`/projects/${project.id}`);
  const actions = page.getByRole('complementary', { name: copy.SubjectWorkspaceActions });

  await actions.getByRole('button', { name: copy.SubjectIconTitle }).click();
  const icon = page.getByRole('dialog', { name: copy.SubjectIconTitle });

  await icon.getByRole('button', { name: copy.SubjectIconSymbols, exact: true }).click();
  await icon.getByRole('radio', { name: copy.SubjectColorBlue }).click();
  await icon.getByRole('radio', { name: copy.SubjectSymbolDna }).click();

  await expectScreenshot('dialog-subject-icon', {
    ready: () => expect(icon).toBeVisible()
  });
  await setTheme('light');
  await expectScreenshot('dialog-subject-icon', {
    ready: () => expect(icon).toBeVisible()
  });
  await setTheme('dark');
  await setDevice('phone');
  await expectScreenshot('dialog-subject-icon', {
    ready: () => expect(icon).toBeVisible()
  });
});

test('Board subject delete dialog', async ({
  page,
  rpc,
  expect,
  expectScreenshot,
  setDevice,
  setTheme
}) => {
  const project = await seedBiology({ rpc });

  await page.goto(`/projects/${project.id}`);
  const actions = page.getByRole('complementary', { name: copy.SubjectWorkspaceActions });

  await actions.getByRole('button', { name: copy.ProjectSettingsDelete }).click();
  const remove = page.getByRole('alertdialog', { name: copy.ProjectSettingsDelete });
  const hint = remove.getByText(copy.ProjectSettingsConfirmMismatch);

  await remove.getByRole('textbox').fill('Biolog');

  await expectScreenshot('dialog-delete-subject', {
    ready: () => expect(hint).toBeVisible()
  });
  await setTheme('light');
  await expectScreenshot('dialog-delete-subject', {
    ready: () => expect(hint).toBeVisible()
  });
  await setTheme('dark');
  await setDevice('phone');
  await expectScreenshot('dialog-delete-subject', {
    ready: () => expect(hint).toBeVisible()
  });
});

test('Board subject loading', async ({
  page,
  rpc,
  liveReads,
  expect,
  expectScreenshot,
  setDevice,
  setTheme
}) => {
  const project = await seedBiology({ rpc });

  liveReads.withhold('projects.get');
  await page.goto(`/projects/${project.id}`);
  const opening = page.getByText(copy.SubjectOpening.replace('{name}', 'Biology'));

  await expectScreenshot('subject-loading', {
    ready: () => expect(opening).toBeVisible()
  });
  await setTheme('light');
  await expectScreenshot('subject-loading', {
    ready: () => expect(opening).toBeVisible()
  });
  await setTheme('dark');
  await setDevice('tablet');
  await expectScreenshot('subject-loading', {
    ready: () => expect(opening).toBeVisible()
  });
  await setDevice('phone');
  await expectScreenshot('subject-loading', {
    ready: () => expect(opening).toBeVisible()
  });
});

test('Board subject error', async ({
  stabilizeReplicaId,
  page,
  rpc,
  failRowReads,
  expect,
  expectScreenshot,
  setDevice,
  setTheme
}) => {
  // The server's health probe reads the first subject row, so an earlier subject keeps it
  // readable while Biology's own row fails.
  await rpc.client.projects.create({ name: 'Chemistry' });
  const project = await seedBiology({ rpc });
  const picker = page.getByRole('combobox', { name: copy.ChooseProject });
  const sidebar = page.getByRole('complementary', { name: copy.SidebarNavigation });

  await page.goto('/projects');
  await picker.click();
  const biology = page.getByRole('option', { name: /Biology/ });

  await expect(biology).toBeVisible();
  // Study has already listed the subject when its own row becomes unreadable.
  await using _unreadable = await failRowReads('projects', project.id);

  await biology.click();
  const failed = page.getByRole('heading', { name: copy.SubjectOpenErrorTitle });
  const named = page.getByText(copy.SubjectOpenErrorBody.replace('{name}', 'Biology'));
  const diagnostic = page.locator('.ui-state-message-detail');

  async function captureError() {
    await expect(diagnostic).toHaveText(copy.SubjectReadFailed.replace('{id}', String(project.id)));
    await expect(diagnostic).toBeVisible();
    await using _id = await stabilizeReplicaId(diagnostic, project.id, '257939893897804930');

    await expectScreenshot('subject-error', { ready: () => expect(failed).toBeVisible() });
  }

  await expect(named).toBeVisible();
  await expect(sidebar.getByRole('link', { name: /Cellular respiration/ })).toBeVisible();
  await captureError();
  await setTheme('light');
  await captureError();
  await setTheme('dark');
  await setDevice('tablet');
  await captureError();
  await setDevice('phone');
  await captureError();
});
