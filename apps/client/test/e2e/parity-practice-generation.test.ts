import { StudyError } from '@study/contracts';
import type { ProjectId } from '@study/contracts';
import { catalogs } from '@study/localization';
import { test } from '@study/testing';
import { Effect } from 'effect';

import { biologyLibrary, studyPage } from './fixtures/biology.ts';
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

/**
 * The Biology library of the practice boards, with "Membrane transport" requested from three
 * of its notes; the earlier deck is the history the draft is checked against.
 */
async function membraneTransport(rpc: Rpc, study: test.browser.Context['study']) {
  const library = await biologyLibrary(rpc, study.notes);
  const [membrane, , krebs] = library.notes;
  const inputs = [...library.inputs];

  for (const note of [membrane!, krebs!])
    inputs.push(
      await rpc.runPromise(
        rpc.client['notes.captureStudyEvidence']({ noteId: note.id, projectId: library.project.id })
      )
    );

  return { ...library, inputs, history: study.history(library.concepts.version) };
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
    // Materials list newest first, so the queued slides sit above the extracted lecture;
    // the board lists them the other way round.
    await app.workers.stop();
    await rpc.runPromise(
      rpc.client['sources.createSource']({
        projectId: project.id,
        name: 'Lecture 8 slides.pptx',
        bytes: await Bun.file(materialFormats.pptx.path).bytes()
      })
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
  async ({ page, rpc, study, expect, expectScreenshot }) => {
    const library = await membraneTransport(rpc, study);
    const generation = study.generate(
      study.agents.flashcards,
      { input, output: cards, hold: true },
      library.history
    );
    const request = await study.request({
      title,
      projectId: library.project.id,
      kind: 'flashcards',
      inputs: library.inputs
    });

    await generation.called;
    await page.goto(`/practice/generations/${request.id}?project=${library.project.id}`);
    const main = page.getByRole('main');
    const steps = main.getByLabel(copy.AgentActivitySteps);
    const status = page.getByRole('status', { name: copy.AgentRunFlashcards });

    await expectScreenshot('PracticeGenerating', {
      target: 'viewport',
      ready: async () => {
        await expect(status).toBeVisible();
        await expect(steps).toBeVisible();
      }
    });
    await expectScreenshot('PracticeGenerating', {
      target: 'viewport',
      theme: 'light',
      ready: async () => {
        await expect(status).toBeVisible();
        await expect(steps).toBeVisible();
      }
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
      ready: () => expect(steps).toBeVisible()
    });
    await expectScreenshot('PracticeGeneratingPhone', {
      target: 'viewport',
      ready: () => expect(steps).toBeVisible()
    });
    generation.release();
    await expect
      .poll(async () => (await study.snapshot(request.id)).resultVersionId)
      .not.toBeNull();
  }
);

test.browser.stable(
  'Parity practice generation failed',
  async ({ page, rpc, study, expect, expectScreenshot }) => {
    const library = await membraneTransport(rpc, study);
    const failure = study.failGeneration(
      study.agents.flashcards,
      {
        input,
        error: new StudyError(
          'invalid_input',
          'The model stopped answering while writing the cards'
        ),
        hold: true
      },
      library.history
    );
    // The draft runs for twelve seconds before the model stops answering, as on the board.
    const request = await rpc.ago(12, async () => {
      const started = await study.request({
        title,
        projectId: library.project.id,
        kind: 'flashcards',
        inputs: library.inputs
      });

      await failure.called;

      return started;
    });

    failure.release();
    await expect
      .poll(async () => (await study.snapshot(request.id)).errorKind)
      .toBe('invalid_input');
    await page.goto(`/practice/generations/${request.id}?project=${library.project.id}`);
    const failed = page
      .getByRole('main')
      .getByRole('heading', { name: copy.PracticeGenerationFailedFlashcards });
    const status = page.getByRole('status', { name: copy.PracticeGenerationFailedStatus });

    await expectScreenshot('PracticeFailed', {
      target: 'viewport',
      ready: async () => {
        await expect(status).toBeVisible();
        await expect(failed).toBeVisible();
      }
    });
    await expectScreenshot('PracticeFailed', {
      target: 'viewport',
      theme: 'light',
      ready: async () => {
        await expect(status).toBeVisible();
        await expect(failed).toBeVisible();
      }
    });
    await status.click({ button: 'right' });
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
      ready: () => expect(failed).toBeVisible()
    });
    await expectScreenshot('PracticeFailedPhone', {
      target: 'viewport',
      ready: () => expect(failed).toBeVisible()
    });
  }
);
