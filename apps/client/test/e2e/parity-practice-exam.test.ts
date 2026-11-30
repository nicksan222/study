import { StudyError } from '@study/contracts';
import { catalogs } from '@study/localization';
import { test } from '@study/testing';

const copy = catalogs.english;

test.browser.use({ aiEnabled: true });

type Context = Pick<test.browser.Context, 'page' | 'study' | 'ai' | 'expect'>;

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

  await page.goto(`/practice?project=${fixture.project.id}`);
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
  const history = [{ question, hint, answer: incomplete }] as const;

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
    history: [...history, { question: followup, reply, answer: final }] as const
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

test.browser.stable(
  'Parity practice written exam',
  async ({ page, study, ai, expect, expectScreenshot }) => {
    const main = page.locator('main');

    await examSession(
      { page, study, ai, expect },
      {
        exam: async () => {
          await expectScreenshot('WrittenExam', {
            target: 'viewport',
            ready: () => expect(main).toBeVisible()
          });
          await expectScreenshot('WrittenExam', {
            target: 'viewport',
            theme: 'light',
            ready: () => expect(main).toBeVisible()
          });
        },
        leave: () =>
          expectScreenshot('WrittenExamLeave', {
            target: 'viewport',
            ready: () => leaveDialog({ page, expect })
          }),
        error: () =>
          expectScreenshot('WrittenExamError', {
            target: 'viewport',
            ready: () => expect(main).toBeVisible()
          }),
        thinking: () =>
          expectScreenshot('WrittenExamThinking', {
            target: 'viewport',
            ready: () => expect(main).toBeVisible()
          }),
        summary: async () => {
          await expectScreenshot('WrittenExamSummary', {
            target: 'viewport',
            ready: () => expect(main).toBeVisible()
          });
          await expectScreenshot('WrittenExamSummary', {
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
  'Parity practice written exam handheld',
  async ({ page, study, ai, expect, expectScreenshot }) => {
    const main = page.locator('main');
    const toggle = page.getByRole('button', { name: copy.PracticeActions, exact: true });

    await examSession(
      { page, study, ai, expect },
      {
        exam: async () => {
          await expectScreenshot('WrittenExamTablet', {
            target: 'viewport',
            ready: () => expect(main).toBeVisible()
          });
          await expectScreenshot('WrittenExamPhone', {
            target: 'viewport',
            ready: () => expect(main).toBeVisible()
          });
          await toggle.click();
          const sheet = page.getByRole('dialog', { name: copy.PracticeDetails });

          await expectScreenshot('WrittenExamDetailsMobile', {
            target: 'viewport',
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
        leave: async () => {
          await expectScreenshot('WrittenExamLeaveTablet', {
            target: 'viewport',
            ready: () => leaveDialog({ page, expect })
          });
          await expectScreenshot('WrittenExamLeavePhone', {
            target: 'viewport',
            ready: () => leaveDialog({ page, expect })
          });
        },
        error: async () => {
          await expectScreenshot('WrittenExamErrorTablet', {
            target: 'viewport',
            ready: () => expect(main).toBeVisible()
          });
          await expectScreenshot('WrittenExamErrorPhone', {
            target: 'viewport',
            ready: () => expect(main).toBeVisible()
          });
        },
        thinking: async () => {
          await expectScreenshot('WrittenExamThinkingTablet', {
            target: 'viewport',
            ready: () => expect(main).toBeVisible()
          });
          await expectScreenshot('WrittenExamThinkingPhone', {
            target: 'viewport',
            ready: () => expect(main).toBeVisible()
          });
        },
        summary: async () => {
          await expectScreenshot('WrittenExamSummaryTablet', {
            target: 'viewport',
            ready: () => expect(main).toBeVisible()
          });
          await expectScreenshot('WrittenExamSummaryPhone', {
            target: 'viewport',
            ready: () => expect(main).toBeVisible()
          });
        }
      }
    );
  }
);
