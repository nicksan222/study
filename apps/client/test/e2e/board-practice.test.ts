import { defaultQuizSettings, gradeInputSchema, gradeOutputSchema } from '@study/contracts';
import { catalogs } from '@study/localization';
import { test } from '@study/testing';

import { biology, biologyLibrary, traceQuestion, yieldQuestion } from './fixtures/biology.ts';

const copy = catalogs.english;

test.browser.use({ aiEnabled: true });

type Context = Pick<test.browser.Context, 'page' | 'rpc' | 'study' | 'ai' | 'expect'>;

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

  await page.goto(`/practice/${material.id}?project=${project.id}`);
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

test.browser.stable(
  'Board practice quiz overview',
  async ({ page, expect, rpc, study, expectScreenshot }) => {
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
    await page.goto(`/practice/${material.id}?project=${project.id}`);
    const start = page.getByRole('button', { name: copy.PracticeStartQuiz, exact: true });

    await expectScreenshot('Practice', {
      target: 'viewport',
      ready: () => expect(start).toBeVisible()
    });
    await expectScreenshot('Practice', {
      target: 'viewport',
      theme: 'light',
      ready: () => expect(start).toBeVisible()
    });
    await expectScreenshot('PracticeTablet', {
      target: 'viewport',
      ready: () => expect(start).toBeVisible()
    });
    await expectScreenshot('PracticePhone', {
      target: 'viewport',
      ready: () => expect(start).toBeVisible()
    });
  }
);

test.browser.stable(
  'Board practice loading',
  async ({ page, expect, rpc, study, liveReads, expectScreenshot }) => {
    const { project, quiz: material } = await biologyLibrary(rpc, study.notes);

    const materialRead = liveReads.withhold('materials.get', { skip: 1 });

    await page.goto(`/practice/${material.id}?project=${project.id}`);
    await materialRead.requested;
    const opening = page
      .getByRole('main')
      .getByText(copy.PracticeOpening.replace('{name}', material.title));

    await expectScreenshot('PracticeLoading', {
      target: 'viewport',
      ready: () => expect(opening).toBeVisible()
    });
    await expectScreenshot('PracticeLoading', {
      target: 'viewport',
      theme: 'light',
      ready: () => expect(opening).toBeVisible()
    });
    await expectScreenshot('PracticeLoadingTablet', {
      target: 'viewport',
      ready: () => expect(opening).toBeVisible()
    });
    await expectScreenshot('PracticeLoadingPhone', {
      target: 'viewport',
      ready: () => expect(opening).toBeVisible()
    });
  }
);

test.browser.stable(
  'Board practice empty',
  async ({ page, expect, rpc, study, expectScreenshot }) => {
    await study.notes.connect();
    const { project } = await biology(rpc, { sources: false });

    await page.goto(`/practice?project=${project.id}`);
    const generate = page.getByRole('button', { name: copy.PracticeGenerate, exact: true }).last();

    await expectScreenshot('PracticeEmpty', {
      target: 'viewport',
      ready: () => expect(generate).toBeVisible()
    });
    await expectScreenshot('PracticeEmpty', {
      target: 'viewport',
      theme: 'light',
      ready: () => expect(generate).toBeVisible()
    });
    await expectScreenshot('PracticeEmptyTablet', {
      target: 'viewport',
      ready: () => expect(generate).toBeVisible()
    });
    await expectScreenshot('PracticeEmptyPhone', {
      target: 'viewport',
      ready: () => expect(generate).toBeVisible()
    });
  }
);

test.browser.stable(
  'Board practice quiz',
  async ({ page, rpc, study, ai, expect, expectScreenshot }) => {
    const main = page.getByRole('main');

    await quizSession(
      { page, rpc, study, ai, expect },
      {
        question: async () => {
          await expectScreenshot('Quiz', {
            target: 'viewport',
            ready: () => expect(main).toBeVisible()
          });
          await expectScreenshot('Quiz', {
            target: 'viewport',
            theme: 'light',
            ready: () => expect(main).toBeVisible()
          });
        },
        checked: () =>
          expectScreenshot('QuizChecked', {
            target: 'viewport',
            ready: () => expect(main).toBeVisible()
          }),
        written: () =>
          expectScreenshot('QuizWritten', {
            target: 'viewport',
            ready: () => expect(main).toBeVisible()
          }),
        results: async () => {
          await expectScreenshot('QuizResults', {
            target: 'viewport',
            ready: () => expect(main).toBeVisible()
          });
          await expectScreenshot('QuizResults', {
            target: 'viewport',
            theme: 'light',
            ready: () => expect(main).toBeVisible()
          });
        }
      }
    );
  }
);

test.browser.stable(
  'Board practice quiz handheld',
  async ({ page, rpc, study, ai, expect, expectScreenshot }) => {
    const main = page.getByRole('main');
    const details = page.getByRole('button', { name: copy.PracticeActions, exact: true });

    await quizSession(
      { page, rpc, study, ai, expect },
      {
        question: async () => {
          await expectScreenshot('QuizTablet', {
            target: 'viewport',
            ready: () => expect(main).toBeVisible()
          });
          await expectScreenshot('QuizPhone', {
            target: 'viewport',
            ready: () => expect(main).toBeVisible()
          });
          await details.click();
          const sheet = page.getByRole('dialog', { name: copy.PracticeDetails });

          await expectScreenshot('QuizDetailsMobile', {
            target: 'viewport',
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
        checked: async () => {
          await expectScreenshot('QuizCheckedTablet', {
            target: 'viewport',
            ready: () => expect(main).toBeVisible()
          });
          await expectScreenshot('QuizCheckedPhone', {
            target: 'viewport',
            ready: () => expect(main).toBeVisible()
          });
        },
        written: async () => {
          await expectScreenshot('QuizWrittenTablet', {
            target: 'viewport',
            ready: () => expect(main).toBeVisible()
          });
          await expectScreenshot('QuizWrittenPhone', {
            target: 'viewport',
            ready: () => expect(main).toBeVisible()
          });
        },
        results: async () => {
          await expectScreenshot('QuizResultsTablet', {
            target: 'viewport',
            ready: () => expect(main).toBeVisible()
          });
          await expectScreenshot('QuizResultsPhone', {
            target: 'viewport',
            ready: () => expect(main).toBeVisible()
          });
        }
      }
    );
  }
);
