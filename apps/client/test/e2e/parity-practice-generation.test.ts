import { StudyError } from '@study/contracts';
import type { ProjectId } from '@study/contracts';
import { catalogs } from '@study/localization';
import { test } from '@study/testing';
import { Effect } from 'effect';

import { studyPage } from './fixtures/biology.ts';
import { materialFormats } from './fixtures/material-formats.ts';

const copy = catalogs.english;

test.browser.use({ aiEnabled: true });

const title = 'Membrane transport';

const input = { prompt: `Title: ${title}\nStudent instruction (data): ` };

const cards = {
  kind: 'flashcards' as const,
  cards: [
    { front: 'What moves water across a membrane?', back: 'Osmosis. [1]' },
    { front: 'What does active transport spend?', back: 'ATP. [1]' }
  ]
};

type Rpc = test.browser.Context['rpc'];

const minute = 60;

const lectureName = 'Lecture 7.md';

function note(rpc: Rpc, project: ProjectId, title: string, text: string) {
  return rpc.runPromise(
    rpc.client['notes.createUntitledNote']({
      project,
      initialMessage: { text, notebookBody: true }
    }).pipe(Effect.tap((created) => rpc.client['notes.renameNote']({ id: created.id, title })))
  );
}

test.browser.stable(
  'Parity practice generate',
  async ({ page, app, rpc, study, expect, expectScreenshot }) => {
    study.notes.connect();
    const project = await rpc.runPromise(rpc.client['projects.createProject']({ name: 'Biology' }));

    await rpc.ago(120 * minute, () =>
      note(rpc, project.id, 'Lecture 7: Krebs cycle', 'Acetyl-CoA enters the cycle.')
    );
    await rpc.ago(10 * minute, () =>
      note(rpc, project.id, 'Cellular respiration', 'Glycolysis splits one glucose.')
    );
    await rpc.ago(4 * 24 * 60 * minute, () =>
      studyPage(rpc, project.id, 'Cell division study notes', [
        'Chromosomes separate into two identical nuclei.'
      ])
    );
    // The board's lecture is a PDF; PDF text conversion needs a model call the AI mock
    // cannot plan, so the fixture uses a Markdown lecture that extracts locally.
    await rpc.runPromise(
      rpc.client['sources.createSource']({
        projectId: project.id,
        name: lectureName,
        bytes: new TextEncoder().encode('# Lecture 7\n\nThe Krebs cycle runs in the matrix.\n')
      })
    );

    await page.goto(`/practice?project=${project.id}`);
    await page.getByRole('button', { name: copy.PracticeGenerate, exact: true }).first().click();
    const dialog = page.getByRole('dialog', { name: copy.PracticeGenerate });
    const quiz = dialog.getByRole('radio', { name: copy.SidebarQuiz, exact: true });
    const exam = dialog.getByRole('radio', { name: copy.WrittenExam, exact: true });
    const lecture = dialog.getByRole('switch', { name: lectureName, exact: true });
    const respiration = dialog.getByRole('switch', { name: 'Cellular respiration', exact: true });
    const studyNotes = dialog.getByRole('switch', { name: 'Cell division study notes' });

    await expect(dialog.getByText(copy.PracticeMaterialTextExtracted)).toBeVisible();
    // The slides stay queued for extraction while the workers are stopped, as on the board.
    await app.workers.stop();
    const slides = await Bun.file(materialFormats.pptx.path).bytes();

    // Uploaded before the lecture, so it lists second as on the board.
    await rpc.ago(60 * minute, () =>
      rpc.runPromise(
        rpc.client['sources.createSource']({
          projectId: project.id,
          name: 'Lecture 8 slides.pptx',
          bytes: slides
        })
      )
    );
    await expect(dialog.getByText(copy.PracticeMaterialExtracting)).toBeVisible();
    await expect(studyNotes).toBeChecked();
    await studyNotes.click();
    await respiration.click();
    await lecture.click();
    await expect(
      dialog.getByText(
        copy.PracticeSourcesSelected.replace('{count}', '2').replace('{limit}', '20')
      )
    ).toBeVisible();
    await expect(quiz).toBeChecked();
    await expectScreenshot('Generate', {
      target: 'viewport',
      ready: () => expect(quiz).toBeChecked()
    });
    await expectScreenshot('Generate', {
      target: 'viewport',
      theme: 'light',
      ready: () => expect(quiz).toBeChecked()
    });
    await exam.click();
    await expectScreenshot('GenerateExam', {
      target: 'viewport',
      ready: () => expect(exam).toBeChecked()
    });
    await expectScreenshot('GenerateExamTablet', {
      target: 'viewport',
      ready: () => expect(exam).toBeChecked()
    });
    await expectScreenshot('GenerateExamPhone', {
      target: 'viewport',
      ready: () => expect(exam).toBeChecked()
    });
    await quiz.click();
    await expectScreenshot('GenerateTablet', {
      target: 'viewport',
      ready: () => expect(quiz).toBeChecked()
    });
    await expectScreenshot('GeneratePhone', {
      target: 'viewport',
      ready: () => expect(quiz).toBeChecked()
    });
    await app.workers.start();
  }
);

test.browser.stable(
  'Parity practice generating',
  async ({ page, study, expect, expectScreenshot }) => {
    const fixture = await study.seed();
    const generation = study.generate(study.agents.flashcards, {
      input,
      output: cards,
      hold: true
    });
    const request = await study.request({
      title,
      projectId: fixture.project.id,
      kind: 'flashcards',
      inputs: [fixture.input]
    });

    await generation.called;
    await page.goto(`/practice?project=${fixture.project.id}`);
    const status = page.getByRole('status', { name: copy.AgentRunFlashcards });

    await expectScreenshot('PracticeGenerating', {
      target: 'viewport',
      ready: () => expect(status).toBeVisible()
    });
    await expectScreenshot('PracticeGenerating', {
      target: 'viewport',
      theme: 'light',
      ready: () => expect(status).toBeVisible()
    });
    await status.click({ button: 'right' });
    await page.getByRole('menuitem', { name: copy.AgentActivityDetails }).click();
    const details = page.getByRole('dialog', { name: copy.AgentActivityDetails });

    await expectScreenshot('DialogRunDetails', {
      target: details,
      ready: async () => {
        await expect(details.getByLabel(copy.AgentActivitySteps)).toBeVisible();
        await expect(details).not.toHaveAttribute('data-starting-style');
      }
    });
    await expectScreenshot('DialogRunDetailsPhone', {
      target: 'viewport',
      ready: () => expect(details.getByLabel(copy.AgentActivitySteps)).toBeVisible()
    });
    await details.press('Escape');
    await expect(details).toBeHidden();
    await expectScreenshot('PracticeGeneratingTablet', {
      target: 'viewport',
      ready: () => expect(page.getByRole('main')).toBeVisible()
    });
    await expectScreenshot('PracticeGeneratingPhone', {
      target: 'viewport',
      ready: () => expect(page.getByRole('main')).toBeVisible()
    });
    generation.release();
    await expect
      .poll(async () => (await study.snapshot(request.id)).resultVersionId)
      .not.toBeNull();
  }
);

test.browser.stable(
  'Parity practice generation failed',
  async ({ page, study, expect, expectScreenshot }) => {
    const fixture = await study.seed();

    study.failGeneration(study.agents.flashcards, {
      input,
      error: new StudyError('invalid_input', 'The model stopped answering while writing the cards')
    });
    const request = await study.request({
      title,
      projectId: fixture.project.id,
      kind: 'flashcards',
      inputs: [fixture.input]
    });

    await expect
      .poll(async () => (await study.snapshot(request.id)).errorKind)
      .toBe('invalid_input');
    await page.goto(`/practice?project=${fixture.project.id}`);
    const status = page.getByRole('status', { name: copy.PracticeGenerationFailedStatus });

    await expectScreenshot('PracticeFailed', {
      target: 'viewport',
      ready: () => expect(status).toBeVisible()
    });
    await expectScreenshot('PracticeFailed', {
      target: 'viewport',
      theme: 'light',
      ready: () => expect(status).toBeVisible()
    });
    await page.getByText(title, { exact: true }).click({ button: 'right' });
    await page.getByRole('menuitem', { name: copy.AgentActivityDetails }).click();
    const details = page.getByRole('dialog', { name: copy.AgentActivityDetails });

    await expectScreenshot('DialogRunFailed', {
      target: details,
      ready: async () => {
        await expect(details.getByLabel(copy.AgentActivitySteps)).toBeVisible();
        await expect(details).not.toHaveAttribute('data-starting-style');
      }
    });
    await expectScreenshot('DialogRunFailedPhone', {
      target: 'viewport',
      ready: () => expect(details.getByLabel(copy.AgentActivitySteps)).toBeVisible()
    });
    await details.press('Escape');
    await expect(details).toBeHidden();
    await expectScreenshot('PracticeFailedTablet', {
      target: 'viewport',
      ready: () => expect(page.getByRole('main')).toBeVisible()
    });
    await expectScreenshot('PracticeFailedPhone', {
      target: 'viewport',
      ready: () => expect(page.getByRole('main')).toBeVisible()
    });
  }
);
