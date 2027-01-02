import { catalogs } from '@study/localization';
import {
  assistantAgentNames,
  Language,
  replyInputSchema,
  replyOutputSchema,
  StudyError
} from '@study/server/api';
import type { ErrorKind } from '@study/server/api';

import { biology } from './fixtures/biology.ts';
import { test } from './harness/index.ts';
import type { BrowserFixtures } from './harness/index.ts';

const copy = catalogs.english;

test.use({ aiEnabled: true });

type Context = Pick<BrowserFixtures, 'page' | 'rpc' | 'study' | 'ai' | 'expect' | 'aiSettings'>;

const assistant = {
  id: assistantAgentNames.assistant,
  input: replyInputSchema,
  output: replyOutputSchema
};

const question = 'How many ATP does one glucose yield?';

const answer = 'About 30 ATP per glucose.';

const asked = { messages: [{ role: 'user' as const, content: question }] };

/** One named chat of the Biology subject, asked and repaired through the real application. */
async function openChat(context: Context) {
  const { page, rpc, study, ai, expect, aiSettings } = context;

  await study.notes.connect();
  const { project } = await biology(rpc, { sources: false });
  const note = await rpc.client.notes.newAssistantNote({ key: crypto.randomUUID() });

  await rpc.client.notes.rename({ id: note.id, title: 'ATP yield per glucose' });
  await rpc.client.projects.addNote({ projectId: project.id, noteId: note.id });

  const main = page.getByRole('main');
  const composer = main.getByRole('textbox', { name: copy.StudyChatMessage, exact: true });
  const send = main.getByRole('button', { name: copy.SendMessage, exact: true });
  const settings = aiSettings.action(main);

  await page.goto(`/projects/${project.id}/assistant`);
  await expect(composer).toBeEditable();

  return {
    main,
    composer,
    send,
    settings,
    sendAgain: main.getByRole('button', { name: copy.AssistantSendAgain, exact: true }),
    retry: main.getByRole('button', { name: copy.Retry, exact: true }),
    reply: main.getByText(answer, { exact: true }),
    ask: async () => {
      await composer.fill(question);
      await send.click();
    },
    fail: (kind: ErrorKind) =>
      ai.failNext(assistant, { input: asked, error: new StudyError(kind, 'The provider refused') }),
    answer: () => ai.next(assistant, { input: asked, output: answer }),
    execution: async () => {
      const [execution] = (
        await rpc.client.workflows.executions({ workflows: ['notes.reply'], limit: 1 })
      ).items;

      if (!execution) throw new Error('Assistant reply has no durable execution');

      return execution;
    }
  };
}

type Chat = Awaited<ReturnType<typeof openChat>>;

/** A reply waiting for the provider, which resumes the same durable execution once it answers. */
async function pause(
  { rpc, expect, aiSettings }: Context,
  chat: Chat,
  kind: 'config' | 'model_unavailable'
) {
  chat.fail(kind);
  await chat.ask();
  const notice = chat.main.getByRole('status').filter({ hasText: copy.AssistantSetupTitle });

  await expect(notice).toBeVisible();
  const { id } = await chat.execution();
  const waits = () =>
    expect
      .poll(() => rpc.client.workflows.execution({ id }))
      .toMatchObject({ status: 'suspended', configurationWaitReason: kind });

  return {
    notice,
    async resume() {
      await waits();
      await expect(chat.sendAgain).toBeHidden();

      // Settings refresh the model catalog, and a configuration change makes the reply try again.
      const again = chat.fail(kind);

      await aiSettings.visit(chat.settings);
      await again.called;
      await waits();
      await expect(notice).toBeVisible();

      chat.answer();
      await aiSettings.reconnect();
      await expect(chat.reply).toBeVisible();
      await expect(notice).toBeHidden();
      await expect
        .poll(async () => (await rpc.client.workflows.execution({ id })).status)
        .toBe('completed');
    }
  };
}

test('Board assistant paused for provider setup', async ({
  page,
  rpc,
  study,
  ai,
  expect,
  expectScreenshot,
  aiSettings
}) => {
  const context = { page, rpc, study, ai, expect, aiSettings };
  const chat = await openChat(context);
  const paused = await pause(context, chat, 'config');

  await expect(paused.notice).toContainText(
    `${copy.NoteWaitConfig} ${copy.AssistantSetupDescription}`
  );
  await aiSettings.everywhere(async () => {
    await expectScreenshot('assistant-paused-setup', {
      ready: () => expect(paused.notice).toBeVisible()
    });
  });
  await paused.resume();
});

test('Board assistant paused for an unavailable model', async ({
  page,
  rpc,
  study,
  ai,
  expect,
  expectScreenshot,
  aiSettings
}) => {
  const context = { page, rpc, study, ai, expect, aiSettings };
  const chat = await openChat(context);
  const paused = await pause(context, chat, 'model_unavailable');

  await expect(paused.notice).toContainText(
    `${copy.NoteWaitModel} ${copy.AssistantSetupDescription}`
  );
  await aiSettings.everywhere(async () => {
    await expectScreenshot('assistant-paused-model', {
      ready: () => expect(paused.notice).toBeVisible()
    });
  });
  await paused.resume();
});

test('Board assistant rate limited', async ({
  page,
  rpc,
  app,
  study,
  ai,
  expect,
  expectScreenshot,
  aiSettings
}) => {
  const chat = await openChat({ page, rpc, study, ai, expect, aiSettings });

  // The reply activity makes one attempt and three durable retries before it gives up.
  const attempts = Array.from({ length: 4 }, () => chat.fail('rate_limited'));

  await chat.ask();
  await attempts[0]!.called;
  const { id } = await chat.execution();

  for (const attempt of attempts.slice(1)) {
    await expect.poll(() => app.clock.advanceToWake({ id })).toBe(true);
    await attempt.called;
  }

  const failed = chat.main.getByRole('alert').filter({ hasText: copy.AssistantReplyFailed });

  await expect(failed).toContainText(`${copy.AiFailureRateLimited} ${copy.AssistantMessageKept}`);
  await aiSettings.everywhere(async () => {
    await expectScreenshot('assistant-rate-limited', { ready: () => expect(failed).toBeVisible() });
  });
  await aiSettings.visit(chat.settings);

  chat.answer();
  await chat.sendAgain.click();
  await expect(chat.reply).toBeVisible();
  await expect(failed).toBeHidden();
});

test('Board assistant reply failed without a known cause', async ({
  page,
  rpc,
  study,
  ai,
  expect,
  expectScreenshot,
  aiSettings
}) => {
  const chat = await openChat({ page, rpc, study, ai, expect, aiSettings });

  chat.fail('internal');
  await chat.ask();
  const failed = chat.main.getByRole('alert').filter({ hasText: copy.AssistantReplyFailed });

  await expect(failed).toContainText(copy.AssistantReplyFailedDescription);
  await aiSettings.everywhere(async () => {
    await expectScreenshot('assistant-reply-failed', { ready: () => expect(failed).toBeVisible() });
  });
  await expect(chat.settings).toBeHidden();

  chat.answer();
  await chat.sendAgain.click();
  await expect(chat.reply).toBeVisible();
  await expect(failed).toBeHidden();
});

test('Board assistant without an AI provider', async ({
  page,
  rpc,
  study,
  ai,
  expect,
  expectScreenshot,
  aiSettings
}) => {
  const chat = await openChat({ page, rpc, study, ai, expect, aiSettings });

  await rpc.client.auth.signOut({});
  const notice = chat.main.getByText(copy.AiReadinessSetup, { exact: true });

  await expect(notice).toBeVisible();
  await chat.composer.fill(question);
  await expect(chat.send).toBeDisabled();
  await aiSettings.visit(chat.settings);

  // The phone composer has room for one short button, which names the way to Settings itself.
  const connect = (language: keyof typeof catalogs) =>
    chat.main.getByRole('button', {
      name: catalogs[language].AiReadinessConnectShort,
      exact: true
    });

  await aiSettings.everywhere(async () => {
    await expectScreenshot('assistant-no-provider', {
      ready: () => expect(chat.settings).toBeVisible()
    });
  });
  await aiSettings.visit(connect('english'));

  const preferences = await rpc.client.settings.appSettings({});

  await rpc.client.settings.saveAppSettings({ ...preferences, language: Language.ITALIAN });

  await expectScreenshot('assistant-no-provider-italian', {
    ready: () => expect(connect('italian')).toBeVisible()
  });
  await rpc.client.settings.saveAppSettings(preferences);
  await expect(connect('english')).toBeVisible();

  await aiSettings.reconnect();
  await expect(connect('english')).toBeHidden();
  await expect(chat.composer).toHaveText(question);
  chat.answer();
  await chat.send.click();
  await expect(chat.reply).toBeVisible();
});

test('Board assistant message refused', async ({
  page,
  rpc,
  study,
  ai,
  expect,
  expectScreenshot,
  liveReads,
  aiSettings
}) => {
  const chat = await openChat({ page, rpc, study, ai, expect, aiSettings });

  // The page still believes the account is connected, so only the server can refuse the message.
  await chat.composer.fill(question);
  const status = liveReads.withhold('auth.status');

  await rpc.client.auth.signOut({});
  await status.requested;
  await chat.send.click();
  const refused = chat.main.getByRole('alert').filter({ hasText: copy.AssistantSendFailed });

  await expect(refused).toContainText(`${copy.AiFailureAuth} ${copy.AssistantDraftKept}`);
  await expect(chat.composer).toHaveText(question);
  status.release();
  await expect(chat.sendAgain).toBeDisabled();
  await aiSettings.everywhere(async () => {
    await expectScreenshot('assistant-message-refused', {
      ready: () => expect(refused).toBeVisible()
    });
  });
  await aiSettings.visit(chat.settings);
  await expect(chat.composer).toHaveText(question);

  await aiSettings.reconnect();
  await expect(chat.sendAgain).toBeEnabled();
  chat.answer();
  await chat.sendAgain.click();
  await expect(chat.reply).toBeVisible();
  await expect(refused).toBeHidden();
  await expect(chat.composer).toHaveText('');
});

test('Board assistant provider settings unreadable', async ({
  page,
  rpc,
  study,
  ai,
  expect,
  expectScreenshot,
  liveReads,
  aiSettings
}) => {
  const context = { page, rpc, study, ai, expect, aiSettings };
  const settings = liveReads.fail('settings.llmSettings');
  const chat = await openChat(context);
  const notice = chat.main.getByText(copy.AiReadinessUnavailable, { exact: true });

  await expect(notice).toBeVisible();
  await chat.composer.fill(question);
  await expect(chat.send).toBeDisabled();
  await aiSettings.everywhere(async () => {
    await expectScreenshot('assistant-settings-unreadable', {
      ready: () => expect(notice).toBeVisible()
    });
  });
  await expect(chat.settings).toBeHidden();

  await chat.retry.click();
  await expect(notice).toBeVisible();
  settings.restore();
  await chat.retry.click();
  await expect(notice).toBeHidden();
  await expect(chat.composer).toHaveText(question);
  chat.answer();
  await chat.send.click();
  await expect(chat.reply).toBeVisible();
});

test('Board assistant reply status unreadable', async ({
  page,
  rpc,
  study,
  ai,
  expect,
  expectScreenshot,
  liveReads,
  aiSettings
}) => {
  const context = { page, rpc, study, ai, expect, aiSettings };
  const chat = await openChat(context);

  chat.fail('auth');
  await chat.ask();
  const paused = chat.main.getByRole('status').filter({ hasText: copy.AssistantSetupTitle });

  await expect(paused).toBeVisible();
  const executions = liveReads.fail('workflows.executions');

  await page.reload();
  const unreadable = chat.main
    .getByRole('alert')
    .filter({ hasText: copy.AssistantReplyUnreadable });

  await aiSettings.everywhere(async () => {
    await expectScreenshot('assistant-reply-unreadable', {
      ready: () => expect(unreadable).toBeVisible()
    });
  });
  await expect(chat.settings).toBeHidden();
  executions.restore();
  await chat.retry.click();
  await expect(unreadable).toBeHidden();
  await expect(paused).toBeVisible();
  await expect(chat.settings).toHaveCount(1);
});

test('Board assistant action refused for a missing key', async ({
  page,
  rpc,
  study,
  ai,
  expect,
  expectScreenshot,
  aiSettings
}) => {
  const chat = await openChat({ page, rpc, study, ai, expect, aiSettings });

  ai.next(assistant, {
    input: asked,
    output: answer,
    tools: [
      {
        name: 'update_model_settings',
        params: { medium: { provider: 'anthropic', model: 'e2e-model' } }
      }
    ]
  });
  await chat.ask();
  const refused = chat.main.getByText(copy.AiFailureAuth, { exact: true });
  const paused = chat.main.getByRole('status').filter({ hasText: copy.AssistantSetupTitle });

  await expect(paused).toBeVisible();
  await aiSettings.everywhere(async () => {
    await expectScreenshot('assistant-action-refused', {
      ready: async () => {
        await expect(refused).toBeVisible();
        await expect(paused).toBeVisible();
      }
    });
  });
  await expect(chat.sendAgain).toBeHidden();
  await expect(chat.settings).toHaveCount(1);

  // The refused call belongs to the earlier attempt, so the answered reply asks for nothing more.
  chat.answer();
  await aiSettings.reconnect();
  await expect(chat.reply).toBeVisible();
  await expect(paused).toBeHidden();
  await expect(chat.settings).toBeHidden();
});
