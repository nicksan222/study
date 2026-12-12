import { catalogs } from '@study/localization';
import { defaultQuizSettings, gradeInputSchema, gradeOutputSchema } from '@study/server/api';

import { biology, biologyLibrary, traceQuestion, yieldQuestion } from './fixtures/biology.ts';
import { test } from './harness/index.ts';
import type { BrowserFixtures } from './harness/index.ts';

const copy = catalogs.english;

test.use({ aiEnabled: true });

type Context = Pick<BrowserFixtures, 'page' | 'rpc' | 'study' | 'ai' | 'expect'>;

type Stage = 'question' | 'checked' | 'written' | 'results';

const written =
  'Glucose is split into two pyruvate in the cytoplasm, then each pyruvate enters the mitochondrion.';

/** Answers the Glycolysis quiz with immediate feedback, pausing at each board's state. */
async function quizSession(
  { page, rpc, study, ai, expect }: Context,
  at: Record<Stage, () => Promise<void>>
) {
  const { project, quiz: material } = await biologyLibrary(rpc, study.notes, { second: 'yield' });

  await rpc.client.settings.saveQuizSettings({
    ...defaultQuizSettings,
    feedbackTiming: 'immediate',
    shuffleChoices: false
  });
  const submit = page.getByRole('button', { name: copy.SubmitAnswer, exact: true });
  const next = page.getByRole('button', { name: copy.PracticeNextQuestion, exact: true });

  await page.goto(`/projects/${project.id}/practice/${material.id}`);
  await page.getByRole('button', { name: copy.PracticeStartQuiz, exact: true }).click();
  await page.getByRole('radio', { name: 'In the cytoplasm' }).check();
  await submit.click();
  await next.click();
  await expect(page.getByRole('heading', { name: yieldQuestion.prompt })).toBeVisible();
  await at.question();
  await page.getByRole('radio', { name: '4 ATP' }).check();
  await submit.click();
  await expect(next).toBeVisible();
  await at.checked();
  await next.click();
  await page.getByRole('textbox', { name: copy.YourAnswer }).fill(written);
  await expect(submit).toBeEnabled();
  await at.written();
  const grading = ai.next(
    { id: 'learning.grade', input: gradeInputSchema, output: gradeOutputSchema, mode: 'object' },
    {
      input: {
        prompt: JSON.stringify({
          question: traceQuestion.prompt,
          reference: traceQuestion.referenceAnswer,
          answer: written
        })
      },
      output: {
        verdict: 'correct',
        feedback:
          'You named both steps. Next time mention that each pyruvate loses one CO₂ on the way.'
      }
    }
  );

  await submit.click();
  await grading.called;
  await next.click();
  await page.getByRole('button', { name: copy.PracticeFinishQuiz, exact: true }).click();
  await expect(page.getByText(/^67%/)).toBeVisible();
  await at.results();
}

test('Board practice quiz overview', async ({
  page,
  expect,
  rpc,
  study,
  expectScreenshot,
  setDevice,
  setTheme
}) => {
  const library = await biologyLibrary(rpc, study.notes);
  const { project, inputs, quiz: material } = library;
  const generation = study.generate(
    study.agents.flashcards,
    {
      input: { prompt: 'Title: Membrane transport\nStudent instruction (data): ' },
      output: {
        kind: 'flashcards',
        cards: [{ front: 'What moves water across a membrane?', back: 'Osmosis. [1]' }]
      },
      hold: true
    },
    study.history(library.concepts.version)
  );

  await study.request({
    title: 'Membrane transport',
    projectId: project.id,
    kind: 'flashcards',
    inputs
  });
  await generation.called;
  await page.goto(`/projects/${project.id}/practice/${material.id}`);
  const start = page.getByRole('button', { name: copy.PracticeStartQuiz, exact: true });

  await expectScreenshot('practice', { ready: () => expect(start).toBeVisible() });
  await setTheme('light');
  await expectScreenshot('practice', { ready: () => expect(start).toBeVisible() });
  await setTheme('dark');
  await setDevice('tablet');
  await expectScreenshot('practice', { ready: () => expect(start).toBeVisible() });
  await setDevice('phone');
  await expectScreenshot('practice', { ready: () => expect(start).toBeVisible() });
});

test('Board practice loading', async ({
  page,
  expect,
  rpc,
  study,
  liveReads,
  expectScreenshot,
  setDevice,
  setTheme
}) => {
  const { project, quiz: material } = await biologyLibrary(rpc, study.notes);

  const materialRead = liveReads.withhold('materials.get', { skip: 1 });

  await page.goto(`/projects/${project.id}/practice/${material.id}`);
  await materialRead.requested;
  const opening = page
    .getByRole('main')
    .getByText(copy.PracticeOpening.replace('{name}', material.title));

  await expectScreenshot('practice-loading', { ready: () => expect(opening).toBeVisible() });
  await setTheme('light');
  await expectScreenshot('practice-loading', { ready: () => expect(opening).toBeVisible() });
  await setTheme('dark');
  await setDevice('tablet');
  await expectScreenshot('practice-loading', { ready: () => expect(opening).toBeVisible() });
  await setDevice('phone');
  await expectScreenshot('practice-loading', { ready: () => expect(opening).toBeVisible() });
});

test('Board practice empty', async ({
  page,
  expect,
  rpc,
  study,
  expectScreenshot,
  setDevice,
  setTheme
}) => {
  await study.notes.connect();
  const { project } = await biology(rpc, { sources: false });

  await page.goto(`/projects/${project.id}/practice`);
  const generate = page.getByRole('button', { name: copy.PracticeGenerate, exact: true }).last();

  await expectScreenshot('practice-empty', { ready: () => expect(generate).toBeVisible() });
  await setTheme('light');
  await expectScreenshot('practice-empty', { ready: () => expect(generate).toBeVisible() });
  await setTheme('dark');
  await setDevice('tablet');
  await expectScreenshot('practice-empty', { ready: () => expect(generate).toBeVisible() });
  await setDevice('phone');
  await expectScreenshot('practice-empty', { ready: () => expect(generate).toBeVisible() });
});

test('Board practice quiz', async ({
  page,
  rpc,
  study,
  ai,
  expect,
  expectScreenshot,
  setTheme
}) => {
  const main = page.getByRole('main');

  await quizSession(
    { page, rpc, study, ai, expect },
    {
      question: async () => {
        await expectScreenshot('quiz', { ready: () => expect(main).toBeVisible() });
        await setTheme('light');
        await expectScreenshot('quiz', { ready: () => expect(main).toBeVisible() });
        await setTheme('dark');
      },
      checked: () => expectScreenshot('quiz-checked', { ready: () => expect(main).toBeVisible() }),
      written: () => expectScreenshot('quiz-written', { ready: () => expect(main).toBeVisible() }),
      results: async () => {
        await expectScreenshot('quiz-results', { ready: () => expect(main).toBeVisible() });
        await setTheme('light');
        await expectScreenshot('quiz-results', { ready: () => expect(main).toBeVisible() });
        await setTheme('dark');
      }
    }
  );
});

test('Board practice quiz handheld', async ({
  page,
  rpc,
  study,
  ai,
  expect,
  expectScreenshot,
  setDevice
}) => {
  const main = page.getByRole('main');
  const details = page.getByRole('button', { name: copy.PracticeActions, exact: true });
  /** Captures the state on the tablet, then on the phone, and leaves the journey on the phone. */
  const handheld = async (name: string) => {
    await setDevice('tablet');
    await expectScreenshot(name, { ready: () => expect(main).toBeVisible() });
    await setDevice('phone');
    await expectScreenshot(name, { ready: () => expect(main).toBeVisible() });
  };

  await quizSession(
    { page, rpc, study, ai, expect },
    {
      question: async () => {
        await handheld('quiz');
        await details.click();
        const sheet = page.getByRole('dialog', { name: copy.PracticeDetails });

        await expectScreenshot('quiz-details', {
          ready: async () => {
            await expect(sheet).toHaveAttribute('data-open');
            await expect(sheet).not.toHaveAttribute('data-starting-style');
          }
        });
        await page.keyboard.press('Escape');
        await expect(sheet).toBeHidden();
        await expect(details).toHaveAttribute('aria-expanded', 'false');
        await expect(details).toBeFocused();
      },
      checked: () => handheld('quiz-checked'),
      written: () => handheld('quiz-written'),
      results: () => handheld('quiz-results')
    }
  );
});
