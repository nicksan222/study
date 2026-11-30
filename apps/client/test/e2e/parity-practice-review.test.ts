import { catalogs } from '@study/localization';
import { test } from '@study/testing';

import { biology, keyConcepts, keyConceptsDeck, studyPage } from './fixtures/biology.ts';

const copy = catalogs.english;

type Context = Pick<test.browser.Context, 'page' | 'rpc' | 'expect'>;

type Stage = 'question' | 'answer' | 'done';

/** Reviews the Key concepts deck, pausing at each board's state. */
async function flashcardSession(
  { page, rpc, expect }: Context,
  at: Record<Stage, () => Promise<void>>
) {
  const { project, inputs } = await biology(rpc);
  const material = await keyConceptsDeck(rpc, project.id, inputs);
  const main = page.getByRole('main');
  const show = main.getByRole('button', { name: copy.ShowAnswer });
  const rate = async (name: string) => {
    await show.click();
    await main.getByRole('button', { name }).click();
  };

  await page.goto(`/flashcards/${material.id}?project=${project.id}`);
  await expect(
    main.getByRole('heading', { name: keyConcepts[0]!.front, exact: true })
  ).toBeVisible();
  await at.question();
  await rate(copy.RateGood);
  await show.click();
  await expect(main.getByText(keyConcepts[1]!.back, { exact: true })).toBeVisible();
  await at.answer();
  await main.getByRole('button', { name: copy.RateGood }).click();
  await rate(copy.RateAgain);
  await expect(main.getByRole('heading', { name: copy.PracticeReviewComplete })).toBeVisible();
  await at.done();
}

test.browser.stable(
  'Parity practice flashcards',
  async ({ page, rpc, expect, expectScreenshot }) => {
    const main = page.getByRole('main');

    await flashcardSession(
      { page, rpc, expect },
      {
        question: async () => {
          await expectScreenshot('Flashcards', {
            target: 'viewport',
            ready: () => expect(main).toBeVisible()
          });
          await expectScreenshot('Flashcards', {
            target: 'viewport',
            theme: 'light',
            ready: () => expect(main).toBeVisible()
          });
        },
        answer: () =>
          expectScreenshot('FlashcardsAnswer', {
            target: 'viewport',
            ready: () => expect(main).toBeVisible()
          }),
        done: () =>
          expectScreenshot('FlashcardsDone', {
            target: 'viewport',
            ready: () => expect(main).toBeVisible()
          })
      }
    );
  }
);

test.browser.stable(
  'Parity practice flashcards handheld',
  async ({ page, rpc, expect, expectScreenshot }) => {
    const main = page.getByRole('main');

    await flashcardSession(
      { page, rpc, expect },
      {
        question: async () => {
          await expectScreenshot('FlashcardsTablet', {
            target: 'viewport',
            ready: () => expect(main).toBeVisible()
          });
          await expectScreenshot('FlashcardsPhone', {
            target: 'viewport',
            ready: () => expect(main).toBeVisible()
          });
        },
        answer: async () => {
          await expectScreenshot('FlashcardsAnswerTablet', {
            target: 'viewport',
            ready: () => expect(main).toBeVisible()
          });
          await expectScreenshot('FlashcardsAnswerPhone', {
            target: 'viewport',
            ready: () => expect(main).toBeVisible()
          });
        },
        done: async () => {
          await expectScreenshot('FlashcardsDoneTablet', {
            target: 'viewport',
            ready: () => expect(main).toBeVisible()
          });
          await expectScreenshot('FlashcardsDonePhone', {
            target: 'viewport',
            ready: () => expect(main).toBeVisible()
          });
        }
      }
    );
  }
);

async function studyNotes({ rpc }: Pick<Context, 'rpc'>) {
  const { project } = await biology(rpc, { sources: false });
  const glycolysis = await studyPage(rpc, project.id, 'Glycolysis in one page', [
    ['heading', 'Glycolysis'],
    'Glucose is split into two pyruvate in the cytoplasm.'
  ]);
  const cellDivision = await studyPage(rpc, project.id, 'Cell division study notes', [
    ['heading', 'Cell division'],
    'DNA is copied before mitosis. Each daughter cell receives the same chromosome number.',
    'Chromosomes carry genetic information. Sister chromatids separate at anaphase.',
    ['heading', 'Phases'],
    ['list_item', 'Prophase: chromosomes condense'],
    ['list_item', 'Metaphase: chromosomes line up'],
    ['list_item', 'Anaphase: chromatids separate'],
    ['list_item', 'Telophase: two nuclei form']
  ]);

  return { project, glycolysis, cellDivision };
}

test.browser.stable(
  'Parity practice study notes list',
  async ({ page, rpc, expect, expectScreenshot }) => {
    const { project } = await studyNotes({ rpc });

    await page.goto(`/practice/study-notes?project=${project.id}`);
    const saved = page.getByRole('main').getByText('Glycolysis in one page');

    await expectScreenshot('PracticeStudyNotesList', {
      target: 'viewport',
      ready: () => expect(saved).toBeVisible()
    });
    await expectScreenshot('PracticeStudyNotesList', {
      target: 'viewport',
      theme: 'light',
      ready: () => expect(saved).toBeVisible()
    });
    await expectScreenshot('PracticeStudyNotesListTablet', {
      target: 'viewport',
      ready: () => expect(saved).toBeVisible()
    });
    await expectScreenshot('PracticeStudyNotesListPhone', {
      target: 'viewport',
      ready: () => expect(saved).toBeVisible()
    });
  }
);

test.browser.stable(
  'Parity practice study notes',
  async ({ page, rpc, expect, expectScreenshot }) => {
    const { project, cellDivision } = await studyNotes({ rpc });

    await page.goto(`/practice/study-notes/${cellDivision.id}?project=${project.id}`);
    const phases = page.getByRole('main').getByText('Telophase: two nuclei form');

    await expectScreenshot('StudyNotes', {
      target: 'viewport',
      ready: () => expect(phases).toBeVisible()
    });
    await expectScreenshot('StudyNotes', {
      target: 'viewport',
      theme: 'light',
      ready: () => expect(phases).toBeVisible()
    });
    await expectScreenshot('StudyNotesTablet', {
      target: 'viewport',
      ready: () => expect(phases).toBeVisible()
    });
    await expectScreenshot('StudyNotesPhone', {
      target: 'viewport',
      ready: () => expect(phases).toBeVisible()
    });
  }
);
