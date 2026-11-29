import { StudyError } from '@study/contracts';
import { catalogs } from '@study/localization';
import { test } from '@study/testing';

import { biology } from './fixtures/biology.ts';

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

test.browser.stable(
  'Parity practice generate',
  async ({ page, rpc, study, expect, expectScreenshot }) => {
    study.notes.connect();
    const { project } = await biology(rpc);

    await page.goto(`/practice?project=${project.id}`);
    await page.getByRole('button', { name: copy.PracticeGenerate, exact: true }).first().click();
    const dialog = page.getByRole('dialog', { name: copy.PracticeGenerate });
    const quiz = dialog.getByRole('radio', { name: copy.SidebarQuiz, exact: true });
    const exam = dialog.getByRole('radio', { name: copy.WrittenExam, exact: true });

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
