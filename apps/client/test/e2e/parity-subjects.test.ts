import { plainBlock } from '@study/contracts';
import { catalogs } from '@study/localization';
import { test } from '@study/testing';

import { materialFormats } from './fixtures/material-formats.ts';

const copy = catalogs.english;

const notes = [
  ['Membrane transport', 'Passive vs active transport'],
  ['Enzyme kinetics', 'Km is the substrate level at half of Vmax.'],
  ['Lecture 7: Krebs cycle', 'Acetyl-CoA enters the cycle in the mitochondrial matrix.'],
  ['Cellular respiration', 'Glycolysis splits one glucose into two pyruvate.']
] as const;

async function seedBiology({ rpc }: Pick<test.browser.Context, 'rpc'>) {
  const project = await rpc.runPromise(rpc.client['projects.createProject']({ name: 'Biology' }));

  for (const [title, text] of notes) {
    const note = await rpc.runPromise(
      rpc.client['notes.createUntitledNote']({
        project: project.id,
        initialMessage: { text, notebookBody: true }
      })
    );

    await rpc.runPromise(rpc.client['notes.renameNote']({ id: note.id, title }));
  }

  await rpc.runPromise(
    rpc.client['pages.create']({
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
    })
  );

  for (const [name, format] of [
    ['Lecture 8 slides.pptx', materialFormats.pptx],
    ['Lecture 7.pdf', materialFormats.pdf]
  ] as const)
    await rpc.runPromise(
      rpc.client['sources.createSource']({
        projectId: project.id,
        name,
        bytes: await Bun.file(format.path).bytes()
      })
    );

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
  ] as const) {
    const material = await rpc.runPromise(
      rpc.client['materials.create']({ projectId: project.id, title, content })
    );

    if (content.kind === 'quiz') {
      const attempt = await rpc.runPromise(
        rpc.client['learning.startQuiz']({ versionId: material.version.id })
      );
      const [question] = attempt.questions;

      if (question?.kind === 'true_false')
        await rpc.runPromise(
          rpc.client['learning.answerQuestion']({
            attemptId: attempt.id,
            questionId: question.id,
            answer: {
              type: 'choice',
              choiceIds: question.choices.filter((c) => c.text === 'true').map((c) => c.id)
            }
          })
        );

      await rpc.runPromise(rpc.client['learning.finishQuiz']({ attemptId: attempt.id }));
    }
  }

  return project;
}

test.browser.stable('Parity subjects none yet', async ({ page, expect, expectScreenshot }) => {
  await page.goto('/projects');
  const heading = page.getByRole('heading', { name: copy.SubjectsEmptyTitle });

  await expectScreenshot('SubjectsEmpty', {
    target: 'viewport',
    ready: () => expect(heading).toBeVisible()
  });
  await expectScreenshot('SubjectsEmpty', {
    target: 'viewport',
    theme: 'light',
    ready: () => expect(heading).toBeVisible()
  });
  await expectScreenshot('SubjectsEmptyTablet', {
    target: 'viewport',
    ready: () => expect(heading).toBeVisible()
  });
  await expectScreenshot('SubjectsEmptyPhone', {
    target: 'viewport',
    ready: () => expect(heading).toBeVisible()
  });
});

test.browser.stable('Parity subject overview', async ({ page, rpc, expect, expectScreenshot }) => {
  const project = await seedBiology({ rpc });

  await page.goto(`/projects?project=${project.id}`);
  const main = page.getByRole('main');
  const last = main.getByRole('link', { name: /Key concepts/ });

  await expectScreenshot('SubjectOverview', {
    target: 'viewport',
    ready: () => expect(last).toBeVisible()
  });
  await expectScreenshot('SubjectOverview', {
    target: 'viewport',
    theme: 'light',
    ready: () => expect(last).toBeVisible()
  });
  await expectScreenshot('SubjectOverviewTablet', {
    target: 'viewport',
    ready: () => expect(last).toBeVisible()
  });
  await expectScreenshot('SubjectOverviewPhone', {
    target: 'viewport',
    ready: () => expect(main.getByRole('link', { name: /Cellular respiration/ })).toBeVisible()
  });

  await main.getByRole('button', { name: copy.SubjectDetails }).click();
  const details = page.getByRole('dialog', { name: copy.SubjectDetails });

  await expectScreenshot('SubjectOverviewDetailsMobile', {
    target: 'viewport',
    ready: () => expect(details.getByRole('link', { name: /Glycolysis/ })).toBeVisible()
  });
});

test.browser.stable(
  'Parity subject new dialog',
  async ({ page, rpc, expect, expectScreenshot }) => {
    const project = await seedBiology({ rpc });

    await page.goto(`/projects?project=${project.id}`);
    const sidebar = page.getByRole('complementary', { name: copy.SidebarNavigation });

    await sidebar.getByRole('button', { name: copy.NewProject }).click();
    const create = page.getByRole('dialog', { name: copy.NewProject });

    await create.getByRole('textbox', { name: copy.ProjectName }).fill('Organic chemistry');
    await expectScreenshot('DialogNewSubject', {
      target: create,
      ready: () => expect(create).toBeVisible()
    });
    await expectScreenshot('DialogNewSubject', {
      target: create,
      theme: 'light',
      ready: () => expect(create).toBeVisible()
    });
    await expectScreenshot('DialogNewSubjectPhone', {
      target: 'viewport',
      ready: () => expect(create).toBeVisible()
    });
  }
);

test.browser.stable(
  'Parity subject icon dialog',
  async ({ page, rpc, expect, expectScreenshot }) => {
    const project = await seedBiology({ rpc });

    await page.goto(`/projects?project=${project.id}`);
    const actions = page.getByRole('complementary', { name: copy.SubjectWorkspaceActions });

    await actions.getByRole('button', { name: copy.SubjectIconTitle }).click();
    const icon = page.getByRole('dialog', { name: copy.SubjectIconTitle });

    await icon.getByRole('button', { name: copy.SubjectIconSymbols, exact: true }).click();
    await icon.getByRole('radio', { name: copy.SubjectColorBlue }).click();
    await icon.getByRole('radio', { name: copy.SubjectSymbolDna }).click();

    await expectScreenshot('DialogSubjectIcon', {
      target: icon,
      ready: () => expect(icon).toBeVisible()
    });
    await expectScreenshot('DialogSubjectIcon', {
      target: icon,
      theme: 'light',
      ready: () => expect(icon).toBeVisible()
    });
    await expectScreenshot('DialogSubjectIconPhone', {
      target: 'viewport',
      ready: () => expect(icon).toBeVisible()
    });
  }
);

test.browser.stable(
  'Parity subject delete dialog',
  async ({ page, rpc, expect, expectScreenshot }) => {
    const project = await seedBiology({ rpc });

    await page.goto(`/projects?project=${project.id}`);
    const actions = page.getByRole('complementary', { name: copy.SubjectWorkspaceActions });

    await actions.getByRole('button', { name: copy.ProjectSettingsDelete }).click();
    const remove = page.getByRole('alertdialog', { name: copy.ProjectSettingsDelete });
    const hint = remove.getByText(copy.ProjectSettingsConfirmMismatch);

    await remove.getByRole('textbox').fill('Biolog');

    await expectScreenshot('DialogDeleteSubject', {
      target: remove,
      ready: () => expect(hint).toBeVisible()
    });
    await expectScreenshot('DialogDeleteSubject', {
      target: remove,
      theme: 'light',
      ready: () => expect(hint).toBeVisible()
    });
    await expectScreenshot('DialogDeleteSubjectPhone', {
      target: 'viewport',
      ready: () => expect(hint).toBeVisible()
    });
  }
);

test.browser.stable(
  'Parity subject loading',
  async ({ page, rpc, liveReads, expect, expectScreenshot }) => {
    const project = await seedBiology({ rpc });

    liveReads.withhold('projects.project');
    await page.goto(`/projects?project=${project.id}`);
    const opening = page.getByText(copy.SubjectOpening.replace('{name}', 'Biology'));

    await expectScreenshot('SubjectLoading', {
      target: 'viewport',
      ready: () => expect(opening).toBeVisible()
    });
    await expectScreenshot('SubjectLoading', {
      target: 'viewport',
      theme: 'light',
      ready: () => expect(opening).toBeVisible()
    });
    await expectScreenshot('SubjectLoadingTablet', {
      target: 'viewport',
      ready: () => expect(opening).toBeVisible()
    });
    await expectScreenshot('SubjectLoadingPhone', {
      target: 'viewport',
      ready: () => expect(opening).toBeVisible()
    });
  }
);

test.browser.stable(
  'Parity subject error',
  async ({ page, rpc, failRowReads, expect, expectScreenshot }) => {
    // The server's health probe reads the first subject row, so an earlier subject keeps it
    // readable while Biology's own row fails.
    await rpc.runPromise(rpc.client['projects.createProject']({ name: 'Chemistry' }));
    const project = await seedBiology({ rpc });
    const picker = page.getByRole('combobox', { name: copy.ChooseProject });
    const sidebar = page.getByRole('complementary', { name: copy.SidebarNavigation });

    await page.goto('/projects');
    await picker.click();
    const biology = page.getByRole('option', { name: /Biology/ });

    await expect(biology).toBeVisible();
    // Study has already listed the subject when its own row becomes unreadable.
    using _unreadable = failRowReads('projects', project.id);

    await biology.click();
    const failed = page.getByRole('heading', { name: copy.SubjectOpenErrorTitle });
    const named = page.getByText(copy.SubjectOpenErrorBody.replace('{name}', 'Biology'));

    await expect(named).toBeVisible();
    await expect(sidebar.getByRole('link', { name: /Cellular respiration/ })).toBeVisible();
    await expectScreenshot('SubjectError', {
      target: 'viewport',
      ready: () => expect(failed).toBeVisible()
    });
    await expectScreenshot('SubjectError', {
      target: 'viewport',
      theme: 'light',
      ready: () => expect(failed).toBeVisible()
    });
    await expectScreenshot('SubjectErrorTablet', {
      target: 'viewport',
      ready: () => expect(failed).toBeVisible()
    });
    await expectScreenshot('SubjectErrorPhone', {
      target: 'viewport',
      ready: () => expect(failed).toBeVisible()
    });
  }
);
