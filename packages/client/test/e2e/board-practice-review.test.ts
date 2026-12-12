import { catalogs } from '@study/localization';

import { biology, keyConcepts, keyConceptsDeck, studyPage } from './fixtures/biology.ts';
import { test } from './harness/index.ts';
import type { BrowserFixtures } from './harness/index.ts';

const copy = catalogs.english;

type Context = Pick<BrowserFixtures, 'page' | 'rpc' | 'expect'>;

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

  await page.goto(`/projects/${project.id}/flashcards/${material.id}`);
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

test('Board practice flashcards', async ({ page, rpc, expect, expectScreenshot, setTheme }) => {
  const main = page.getByRole('main');

  await flashcardSession(
    { page, rpc, expect },
    {
      question: async () => {
        await expectScreenshot('flashcards', { ready: () => expect(main).toBeVisible() });
        await setTheme('light');
        await expectScreenshot('flashcards', { ready: () => expect(main).toBeVisible() });
        await setTheme('dark');
      },
      answer: () =>
        expectScreenshot('flashcards-answer', { ready: () => expect(main).toBeVisible() }),
      done: () => expectScreenshot('flashcards-done', { ready: () => expect(main).toBeVisible() })
    }
  );
});

test('Board practice flashcards handheld', async ({
  page,
  rpc,
  expect,
  expectScreenshot,
  setDevice
}) => {
  const main = page.getByRole('main');
  /** Captures the state on the tablet, then on the phone, and leaves the journey on the phone. */
  const handheld = async (name: string) => {
    await setDevice('tablet');
    await expectScreenshot(name, { ready: () => expect(main).toBeVisible() });
    await setDevice('phone');
    await expectScreenshot(name, { ready: () => expect(main).toBeVisible() });
  };

  await flashcardSession(
    { page, rpc, expect },
    {
      question: async () => {
        await setDevice('tablet');
        await expectScreenshot('flashcards', { ready: () => expect(main).toBeVisible() });
        await setDevice('phone');
        await expectScreenshot('flashcards', { ready: () => expect(main).toBeVisible() });
      },
      answer: () => handheld('flashcards-answer'),
      done: () => handheld('flashcards-done')
    }
  );
});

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

test('Board practice study notes list', async ({
  page,
  rpc,
  expect,
  expectScreenshot,
  setDevice,
  setTheme
}) => {
  const { project } = await studyNotes({ rpc });

  await page.goto(`/projects/${project.id}/practice/study-notes`);
  const saved = page.getByRole('main').getByText('Glycolysis in one page');

  await expectScreenshot('study-notes-list', { ready: () => expect(saved).toBeVisible() });
  await setTheme('light');
  await expectScreenshot('study-notes-list', { ready: () => expect(saved).toBeVisible() });
  await setTheme('dark');
  await setDevice('tablet');
  await expectScreenshot('study-notes-list', { ready: () => expect(saved).toBeVisible() });
  await setDevice('phone');
  await expectScreenshot('study-notes-list', { ready: () => expect(saved).toBeVisible() });
});

test('Board practice study notes', async ({
  page,
  rpc,
  expect,
  expectScreenshot,
  setDevice,
  setTheme
}) => {
  const { project, cellDivision } = await studyNotes({ rpc });

  await page.goto(`/projects/${project.id}/practice/study-notes/${cellDivision.id}`);
  const phases = page.getByRole('main').getByText('Telophase: two nuclei form');

  await expectScreenshot('study-notes', { ready: () => expect(phases).toBeVisible() });
  await setTheme('light');
  await expectScreenshot('study-notes', { ready: () => expect(phases).toBeVisible() });
  await setTheme('dark');
  await setDevice('tablet');
  await expectScreenshot('study-notes', { ready: () => expect(phases).toBeVisible() });
  await setDevice('phone');
  await expectScreenshot('study-notes', { ready: () => expect(phases).toBeVisible() });
});
