import { catalogs } from '@study/localization';
import { StudyError } from '@study/server/api';

import { test } from './harness/index.ts';
import type { BrowserFixtures } from './harness/index.ts';

const copy = catalogs.english;

test.use({ aiEnabled: true });

type Context = Pick<BrowserFixtures, 'page' | 'study' | 'ai' | 'expect'>;

type Stage = 'exam' | 'leave' | 'error' | 'thinking' | 'summary';

/** The leave dialog once its opening transition has finished. */
async function leaveDialog({ page, expect }: Pick<Context, 'page' | 'expect'>) {
  const dialog = page.getByRole('dialog', { name: copy.WrittenExamExitTitle });

  await expect(dialog).toHaveAttribute('data-open');
  await expect(dialog).not.toHaveAttribute('data-starting-style');
}

const concept = 'Mitosis';

const question = 'Let’s talk about mitosis. How does it preserve the number of chromosomes?';

const hint = 'Think of what each chromosome looks like just before the cells split.';

const incomplete = 'The cell divides in two.';

const reply = 'Right, there are two cells. Let’s look at what goes into each one.';

const followup = 'What needs to happen to sister chromatids before the cells split?';

const final = 'Each chromosome is copied first, so both cells get one copy.';

const feedback =
  'You covered how chromosomes are copied and shared out, and you named the checkpoint that guards separation.';

/** Takes a written exam on mitosis, pausing at each board's state. */
async function examSession(
  { page, study, ai, expect }: Context,
  at: Record<Stage, () => Promise<void>>
) {
  const fixture = await study.seed();
  const evidence = [{ name: fixture.page.title, preview: study.lecture }];
  const agent = study.agents.writtenExam;

  await page.goto(`/projects/${fixture.project.id}/practice`);
  await page.getByRole('button', { name: copy.PracticeGenerate, exact: true }).first().click();
  const setup = page.getByRole('dialog', { name: copy.PracticeGenerate });

  await setup.getByRole('radio', { name: copy.WrittenExam, exact: true }).click();
  await setup.getByRole('textbox', { name: copy.WrittenExamTopic }).fill(concept);
  ai.next(agent, {
    input: { step: { kind: 'start', topic: concept }, evidence },
    output: { next: { kind: 'opening', concept, question } }
  });
  await setup.getByRole('button', { name: copy.WrittenExamStart }).click();
  const exam = page.getByRole('region', { name: copy.WrittenExam });
  const answer = exam.getByRole('textbox', { name: copy.StudyChatMessage });
  const log = exam.getByRole('log', { name: copy.WrittenExamConversation });
  const actions = page.getByRole('complementary', { name: copy.PracticeActions });

  await expect(log.getByText(question)).toBeVisible();
  await answer.fill(incomplete);
  ai.next(agent, {
    input: {
      step: { kind: 'hint', concept, history: [], current: { question }, draft: incomplete },
      evidence
    },
    output: { next: { kind: 'hint', message: hint } }
  });
  await actions.getByRole('button', { name: copy.WrittenExamHint }).click();
  await expect(log.getByText(hint)).toBeVisible();
  const history = [{ question, hint, answer: incomplete }];

  ai.next(agent, {
    input: { step: { kind: 'answer', concept, history }, evidence },
    output: { next: { kind: 'question', question: followup, reply } }
  });
  await answer.press('Enter');
  await expect(log.getByText(followup, { exact: false })).toBeVisible();
  await at.exam();
  const toggle = exam.getByRole('button', { name: copy.PracticeActions, exact: true });

  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();

  await actions.getByRole('button', { name: copy.WrittenExamExit, exact: true }).click();
  const leave = page.getByRole('dialog', { name: copy.WrittenExamExitTitle });

  await expect(leave).toBeVisible();
  await at.leave();
  await leave.getByRole('button', { name: copy.WrittenExamContinue }).click();
  await expect(leave).toBeHidden();
  const step = {
    kind: 'answer' as const,
    concept,
    history: [...history, { question: followup, reply, answer: final }]
  };

  ai.failNext(agent, {
    input: { step, evidence },
    error: new StudyError('transient', 'Reply unavailable')
  });
  await answer.fill(final);
  await answer.press('Enter');
  await expect(exam.getByText(copy.WrittenExamTurnError)).toBeVisible();
  await at.error();
  const ending = ai.next(agent, {
    input: { step, evidence },
    output: { next: { kind: 'summary', understood: true, feedback } },
    hold: true
  });

  await exam.getByRole('button', { name: copy.SendMessage }).click();
  await ending.called;
  await expect(exam.getByRole('status', { name: copy.WrittenExamThinking })).toBeVisible();
  await at.thinking();
  ending.release();
  await expect(exam.getByRole('heading', { name: copy.WrittenExamUnderstood })).toBeVisible();
  await at.summary();
}

test('Board practice written exam', async ({
  page,
  study,
  ai,
  expect,
  expectScreenshot,
  setTheme
}) => {
  const main = page.locator('main');

  await examSession(
    { page, study, ai, expect },
    {
      exam: async () => {
        await expectScreenshot('written-exam', { ready: () => expect(main).toBeVisible() });
        await setTheme('light');
        await expectScreenshot('written-exam', { ready: () => expect(main).toBeVisible() });
        await setTheme('dark');
      },
      leave: () =>
        expectScreenshot('written-exam-leave', { ready: () => leaveDialog({ page, expect }) }),
      error: () =>
        expectScreenshot('written-exam-error', { ready: () => expect(main).toBeVisible() }),
      thinking: () =>
        expectScreenshot('written-exam-thinking', { ready: () => expect(main).toBeVisible() }),
      summary: async () => {
        await expectScreenshot('written-exam-summary', { ready: () => expect(main).toBeVisible() });
        await setTheme('light');
        await expectScreenshot('written-exam-summary', { ready: () => expect(main).toBeVisible() });
        await setTheme('dark');
      }
    }
  );
});

test('Board practice written exam handheld', async ({
  page,
  study,
  ai,
  expect,
  expectScreenshot,
  setDevice
}) => {
  const main = page.locator('main');
  const toggle = page.getByRole('button', { name: copy.PracticeActions, exact: true });
  /** Captures the state on the tablet, then on the phone, and leaves the journey on the phone. */
  const handheld = async (name: string, ready = () => expect(main).toBeVisible()) => {
    await setDevice('tablet');
    await expectScreenshot(name, { ready });
    await setDevice('phone');
    await expectScreenshot(name, { ready });
  };

  await examSession(
    { page, study, ai, expect },
    {
      exam: async () => {
        await handheld('written-exam');
        await toggle.click();
        const sheet = page.getByRole('dialog', { name: copy.PracticeDetails });

        await expectScreenshot('written-exam-details', {
          ready: async () => {
            await expect(sheet).toHaveAttribute('data-open');
            await expect(sheet).not.toHaveAttribute('data-starting-style');
          }
        });
        await page.keyboard.press('Escape');
        await expect(sheet).toBeHidden();
        await expect(toggle).toHaveAttribute('aria-expanded', 'false');
        await expect(toggle).toBeFocused();
      },
      leave: () => handheld('written-exam-leave', () => leaveDialog({ page, expect })),
      error: () => handheld('written-exam-error'),
      thinking: () => handheld('written-exam-thinking'),
      summary: () => handheld('written-exam-summary')
    }
  );
});
