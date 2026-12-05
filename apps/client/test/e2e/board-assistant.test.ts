import {
  assistantAgentNames,
  plainBlock,
  replyInputSchema,
  replyOutputSchema,
  StudyError
} from '@study/contracts';
import type { JsonValue } from '@study/contracts';
import { catalogs } from '@study/localization';
import { test } from '@study/testing';

import { biologyLibrary, studyPage } from './fixtures/biology.ts';

const copy = catalogs.english;

test.browser.use({ aiEnabled: true });

type Context = Pick<test.browser.Context, 'page' | 'rpc' | 'study' | 'ai' | 'expect'>;

const assistant = {
  id: assistantAgentNames.assistant,
  input: replyInputSchema,
  output: replyOutputSchema
};

const settingsQuestion =
  'Set my new cards per day to 20 and tell me how many flashcards are due today.';

const settingsReply =
  'Done. New cards per day is now **20**, read back and verified.\n\n**24** flashcards are due today across 3 subjects. No other settings changed.';

const summaryQuestion =
  'Read the glycolysis part of Lecture 7.pdf and turn it into a short summary page.';

const day = 24 * 60 * 60;

const earlier = [
  {
    daysAgo: 5,
    title: 'Compare mitosis and meiosis',
    question: 'Compare mitosis and meiosis.',
    answer: 'One division against two'
  },
  {
    daysAgo: 1,
    title: 'Explain chemiosmosis',
    question: 'Explain chemiosmosis.',
    answer: 'Protons flow back through ATP synthase, and that flow drives the enzyme.'
  }
];

const asked = (content: string) => ({ messages: [{ role: 'user' as const, content }] });

/** Resolves once the reply workflow of an Assistant request has committed its result. */
async function replied(rpc: Context['rpc'], requestId: string) {
  const subscription = new AbortController();
  const completed = async () =>
    (await rpc.client.workflows.agentProgress({ correlationId: requestId })).some(
      (run) => run.executionStatus === 'completed'
    );

  try {
    const changes = await rpc.client.system.changes({}, { signal: subscription.signal });

    if (await completed()) return;

    for await (const _change of changes) if (await completed()) return;

    throw new Error('Changes ended before the Assistant reply committed');
  } finally {
    subscription.abort();
  }
}

type Held = { readonly called: Promise<unknown>; readonly release: () => void };

/**
 * Asks with every scripted tool held, starting tool `i` `starts[i]` seconds before the canonical
 * wall time, so each recorded duration is the gap to the next start and the last ends at zero.
 */
async function timed(
  rpc: Context['rpc'],
  ask: () => Promise<unknown>,
  tools: readonly Held[],
  starts: readonly number[]
) {
  for (const [index, tool] of tools.entries()) {
    await rpc.ago(starts[index]!, async () => {
      if (index === 0) await ask();
      else tools[index - 1]!.release();

      await tool.called;
    });
  }

  tools.at(-1)!.release();
}

/**
 * The Biology library with its “Lecture 7.pdf” page, two other subjects, two earlier chats answered
 * one and five days ago, and the open “ATP yield per glucose” chat.
 */
async function workspace({ page, rpc, study, ai, expect }: Context) {
  const { project } = await biologyLibrary(rpc, study.notes);
  const lecture = await studyPage(rpc, project.id, 'Lecture 7.pdf', [
    'Glycolysis splits glucose into two pyruvate in the cytoplasm.'
  ]);

  for (const name of ['Chemistry', 'Physics']) await rpc.client.projects.create({ name });

  for (const chat of earlier) {
    await rpc.ago(chat.daysAgo * day, async () => {
      const note = await rpc.client.notes.newAssistantNote({ key: crypto.randomUUID() });

      ai.next(assistant, { input: asked(chat.question), output: chat.answer });
      const ask = await rpc.client.notes.assistantAsk({
        noteId: note.id,
        text: chat.question,
        intentKey: crypto.randomUUID()
      });

      await replied(rpc, ask.requestId);
      await rpc.client.notes.rename({ id: note.id, title: chat.title });
      await rpc.client.projects.addNote({ projectId: project.id, noteId: note.id });
    });
  }

  const chat = await rpc.client.notes.newAssistantNote({ key: crypto.randomUUID() });

  await rpc.client.notes.rename({ id: chat.id, title: 'ATP yield per glucose' });
  await rpc.client.projects.addNote({ projectId: project.id, noteId: chat.id });

  const main = page.getByRole('main');
  const composer = main.getByRole('textbox', { name: copy.StudyChatMessage, exact: true });
  const chats = page.getByRole('navigation', { name: copy.AssistantChats });

  return {
    project,
    lecture,
    main,
    open: async () => {
      await page.goto(`/assistant?project=${project.id}`);
      await expect(chats.getByText(earlier[1]!.answer)).toBeVisible();
      await expect(chats.getByText(earlier[0]!.answer)).toBeVisible();
    },
    ask: async (question: string) => {
      await composer.fill(question);
      await main.getByRole('button', { name: copy.SendMessage, exact: true }).click();
    }
  };
}

test.browser.stable(
  'Board assistant reply',
  async ({ page, rpc, study, ai, expect, expectScreenshot }) => {
    const chat = await workspace({ page, rpc, study, ai, expect });

    const scripted = ai.next(assistant, {
      input: asked(settingsQuestion),
      output: settingsReply,
      tools: [
        { name: 'read_settings', params: {}, hold: true },
        { name: 'update_review_settings', params: { newCardsPerDay: 20 }, hold: true },
        { name: 'list_subjects', params: { limit: 100 }, hold: true }
      ]
    });

    await chat.open();
    await timed(rpc, () => chat.ask(settingsQuestion), scripted.tools, [0.7, 0.5, 0.1]);
    const reply = chat.main.getByText('No other settings changed.');

    await expect(reply).toBeVisible();
    await chat.main
      .getByRole('button', { name: new RegExp(copy.AssistantCallUpdateReviewSettings) })
      .click();
    const result = chat.main.getByRole('term').filter({ hasText: copy.AssistantToolOutput });

    await expectScreenshot('Assistant', {
      target: 'viewport',
      ready: () => expect(result).toBeVisible()
    });
    await expectScreenshot('Assistant', {
      target: 'viewport',
      theme: 'light',
      ready: () => expect(result).toBeVisible()
    });
    await expectScreenshot('AssistantTablet', {
      target: 'viewport',
      ready: () => expect(result).toBeVisible()
    });
    await expectScreenshot('AssistantPhone', {
      target: 'viewport',
      ready: () => expect(result).toBeVisible()
    });
    await page.getByRole('button', { name: copy.AssistantDetails, exact: true }).click();
    const details = page.getByRole('complementary', { name: copy.AssistantDetails });

    await expectScreenshot('AssistantDetailsMobile', {
      target: 'viewport',
      ready: () => expect(details.getByText(copy.AssistantDeleteChat)).toBeVisible()
    });
  }
);

test.browser.stable(
  'Board assistant thinking',
  async ({ page, rpc, study, ai, expect, expectScreenshot }) => {
    const chat = await workspace({ page, rpc, study, ai, expect });
    const thinking = ai.next(assistant, {
      input: asked(settingsQuestion),
      output: settingsReply,
      hold: true
    });

    await chat.open();
    await chat.ask(settingsQuestion);
    await thinking.called;
    const status = chat.main.getByText(copy.AssistantThinking);

    await expectScreenshot('AssistantThinking', {
      target: 'viewport',
      ready: () => expect(status).toBeVisible()
    });
    await expectScreenshot('AssistantThinking', {
      target: 'viewport',
      theme: 'light',
      ready: () => expect(status).toBeVisible()
    });
    await expectScreenshot('AssistantThinkingTablet', {
      target: 'viewport',
      ready: () => expect(status).toBeVisible()
    });
    await expectScreenshot('AssistantThinkingPhone', {
      target: 'viewport',
      ready: () => expect(status).toBeVisible()
    });
    thinking.release();
    await expect(chat.main.getByText('No other settings changed.')).toBeVisible();
  }
);

const summaryReply =
  'I read pages 4–6 of Lecture 7.pdf and made a one-page summary with the two phases and the net yield.';

/** The tool calls behind the glycolysis summary; the page creation can be held open. */
function summaryTools(
  chat: { project: { id: unknown }; lecture: { id: unknown } },
  held: boolean
): { name: string; params: JsonValue; hold?: boolean }[] {
  return [
    { name: 'read_page', params: { id: String(chat.lecture.id) } },
    {
      name: 'create_page',
      hold: held,
      params: {
        createKey: 'glycolysis-summary',
        title: 'Glycolysis summary',
        projectId: String(chat.project.id),
        document: {
          blocks: JSON.parse(
            JSON.stringify([
              plainBlock('paragraph', 'Glycolysis has an investment and a payoff phase.', {
                type: 'authored'
              })
            ])
          ),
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
      }
    }
  ];
}

test.browser.stable(
  'Board assistant working',
  async ({ page, rpc, study, ai, expect, expectScreenshot }) => {
    const chat = await workspace({ page, rpc, study, ai, expect });
    const reply = ai.next(assistant, {
      input: asked(summaryQuestion),
      output: summaryReply,
      tools: summaryTools(chat, true)
    });

    await chat.open();
    await chat.ask(summaryQuestion);
    await reply.tools[1]!.called;
    const working = chat.main.getByText(copy.AssistantActivityRunning.replace('{count}', '2'));

    await expectScreenshot('AssistantWorking', {
      target: 'viewport',
      ready: () => expect(working).toBeVisible()
    });
    await expectScreenshot('AssistantWorking', {
      target: 'viewport',
      theme: 'light',
      ready: () => expect(working).toBeVisible()
    });
    await expectScreenshot('AssistantWorkingTablet', {
      target: 'viewport',
      ready: () => expect(working).toBeVisible()
    });
    await expectScreenshot('AssistantWorkingPhone', {
      target: 'viewport',
      ready: () => expect(working).toBeVisible()
    });
    reply.tools[1]!.release();
    await expect(chat.main.getByText(summaryReply)).toBeVisible();
  }
);

test.browser.stable(
  'Board assistant sources',
  async ({ page, rpc, study, ai, expect, expectScreenshot }) => {
    const chat = await workspace({ page, rpc, study, ai, expect });

    const scripted = ai.next(assistant, {
      input: asked(summaryQuestion),
      output: summaryReply,
      tools: [
        { name: 'list_pages', params: { projectId: String(chat.project.id) } },
        ...summaryTools(chat, false)
      ].map((tool) => ({ ...tool, hold: true }))
    });

    await chat.open();
    await timed(rpc, () => chat.ask(summaryQuestion), scripted.tools, [1.9, 1.8, 0.6]);
    const done = chat.main.getByText(summaryReply);

    await expectScreenshot('AssistantSources', {
      target: 'viewport',
      ready: () => expect(done).toBeVisible()
    });
    await expectScreenshot('AssistantSources', {
      target: 'viewport',
      theme: 'light',
      ready: () => expect(done).toBeVisible()
    });
    await expectScreenshot('AssistantSourcesTablet', {
      target: 'viewport',
      ready: () => expect(done).toBeVisible()
    });
    await expectScreenshot('AssistantSourcesPhone', {
      target: 'viewport',
      ready: () => expect(done).toBeVisible()
    });
  }
);

test.browser.stable(
  'Board assistant tool failed',
  async ({ page, rpc, study, ai, expect, expectScreenshot }) => {
    const chat = await workspace({ page, rpc, study, ai, expect });
    const question = 'Summarize Lecture 8 slides.pptx into a page.';

    ai.next(assistant, {
      input: asked(question),
      output:
        'I couldn’t read Lecture 8 slides.pptx — its text is still being extracted. I can try again once it’s ready, or use Lecture 7.pdf instead.',
      tools: [
        { name: 'list_pages', params: { projectId: String(chat.project.id) } },
        { name: 'read_page', params: { id: '9007199254740000' } }
      ]
    });
    await chat.open();
    await chat.ask(question);
    const failure = chat.main.getByText(copy.AssistantToolFailedNotFound);

    await expectScreenshot('AssistantToolFailed', {
      target: 'viewport',
      ready: () => expect(failure).toBeVisible()
    });
    await expectScreenshot('AssistantToolFailed', {
      target: 'viewport',
      theme: 'light',
      ready: () => expect(failure).toBeVisible()
    });
    await expectScreenshot('AssistantToolFailedTablet', {
      target: 'viewport',
      ready: () => expect(failure).toBeVisible()
    });
    await expectScreenshot('AssistantToolFailedPhone', {
      target: 'viewport',
      ready: () => expect(failure).toBeVisible()
    });
  }
);

test.browser.stable(
  'Board assistant setup',
  async ({ page, rpc, control, study, ai, expect, expectScreenshot }) => {
    const chat = await workspace({ page, rpc, study, ai, expect });

    ai.failNext(assistant, {
      input: asked(settingsQuestion),
      error: new StudyError('auth', 'The provider did not answer')
    });
    await chat.open();
    await chat.ask(settingsQuestion);
    const failed = chat.main.getByText(copy.AssistantSetupTitle, { exact: true });

    await expectScreenshot('AssistantSetup', {
      target: 'viewport',
      ready: () => expect(failed).toBeVisible()
    });
    await expectScreenshot('AssistantSetup', {
      target: 'viewport',
      theme: 'light',
      ready: () => expect(failed).toBeVisible()
    });
    await expectScreenshot('AssistantSetupTablet', {
      target: 'viewport',
      ready: () => expect(failed).toBeVisible()
    });
    await expectScreenshot('AssistantSetupPhone', {
      target: 'viewport',
      ready: () => expect(failed).toBeVisible()
    });

    const [waiting] = (
      await rpc.client.workflows.executions({ workflows: ['notes.reply'], limit: 1 })
    ).items;

    if (!waiting) throw new Error('Assistant reply has no durable execution');

    expect(waiting).toMatchObject({ status: 'suspended', configurationWaitReason: 'auth' });
    const answer = 'The reply continued after signing in.';

    ai.next(assistant, { input: asked(settingsQuestion), output: answer });
    await control.account.connect({
      subject: 'e2e-student',
      clientId: 'e2e',
      refreshToken: 'e2e-reconnected'
    });
    await expect(chat.main.getByText(answer, { exact: true })).toBeVisible();
    await expect
      .poll(async () => (await rpc.client.workflows.execution({ id: waiting.id })).status)
      .toBe('completed');
  }
);

test.browser.stable(
  'Board assistant reply error',
  async ({ page, rpc, control, study, ai, expect, expectScreenshot }) => {
    const chat = await workspace({ page, rpc, study, ai, expect });

    // The reply activity makes one attempt and three durable retries before it gives up.
    const attempts = Array.from({ length: 4 }, () =>
      ai.failNext(assistant, {
        input: asked(settingsQuestion),
        error: new StudyError('transient', 'The provider did not answer')
      })
    );

    await chat.open();
    await chat.ask(settingsQuestion);
    await attempts[0]!.called;
    const [execution] = (
      await rpc.client.workflows.executions({
        workflows: ['notes.reply'],
        limit: 1
      })
    ).items;

    if (!execution) throw new Error('Assistant reply has no durable execution');

    for (const attempt of attempts.slice(1)) {
      await expect.poll(() => control.clock.advanceToWake({ id: execution.id })).toBe(true);
      await attempt.called;
    }

    const failed = chat.main.getByText(copy.AssistantReplyFailed, { exact: true });

    await expectScreenshot('AssistantError', {
      target: 'viewport',
      ready: () => expect(failed).toBeVisible()
    });
    await expectScreenshot('AssistantError', {
      target: 'viewport',
      theme: 'light',
      ready: () => expect(failed).toBeVisible()
    });
    await expectScreenshot('AssistantErrorTablet', {
      target: 'viewport',
      ready: () => expect(failed).toBeVisible()
    });
    await expectScreenshot('AssistantErrorPhone', {
      target: 'viewport',
      ready: () => expect(failed).toBeVisible()
    });
  }
);

test.browser.stable(
  'Board assistant loading',
  async ({ page, rpc, study, ai, expect, expectScreenshot, liveReads }) => {
    const chat = await workspace({ page, rpc, study, ai, expect });

    await chat.open();
    liveReads.withhold('notes.thread');
    await page.reload();
    const opening = chat.main.getByText(
      copy.AssistantOpening.replace('{title}', 'ATP yield per glucose')
    );

    await expectScreenshot('AssistantLoading', {
      target: 'viewport',
      ready: () => expect(opening).toBeVisible()
    });
    await expectScreenshot('AssistantLoading', {
      target: 'viewport',
      theme: 'light',
      ready: () => expect(opening).toBeVisible()
    });
    await expectScreenshot('AssistantLoadingTablet', {
      target: 'viewport',
      ready: () => expect(opening).toBeVisible()
    });
    await expectScreenshot('AssistantLoadingPhone', {
      target: 'viewport',
      ready: () => expect(opening).toBeVisible()
    });
  }
);

test.browser.stable(
  'Board assistant empty',
  async ({ page, rpc, study, ai, expect, expectScreenshot }) => {
    const chat = await workspace({ page, rpc, study, ai, expect });

    await rpc.client.notes.newAssistantNote({ key: crypto.randomUUID() });
    await page.goto(`/assistant?project=${chat.project.id}`);
    const quiz = chat.main.getByRole('button', {
      name: new RegExp(copy.AssistantSuggestQuizTitle.replace('{subject}', 'Biology'))
    });

    await expectScreenshot('AssistantEmpty', {
      target: 'viewport',
      ready: () => expect(quiz).toBeVisible()
    });
    await expectScreenshot('AssistantEmpty', {
      target: 'viewport',
      theme: 'light',
      ready: () => expect(quiz).toBeVisible()
    });
    await expectScreenshot('AssistantEmptyTablet', {
      target: 'viewport',
      ready: () => expect(quiz).toBeVisible()
    });
    await expectScreenshot('AssistantEmptyPhone', {
      target: 'viewport',
      ready: () => expect(quiz).toBeVisible()
    });
  }
);
