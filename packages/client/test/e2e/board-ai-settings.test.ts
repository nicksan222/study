import { catalogs } from '@study/localization';
import {
  assistantAgentNames,
  Language,
  replyInputSchema,
  replyOutputSchema,
  StudyError
} from '@study/server/api';
import type { Locator } from 'playwright';

import { biology } from './fixtures/biology.ts';
import { test } from './harness/index.ts';
import type { BrowserFixtures } from './harness/index.ts';

const copy = catalogs.english;

type Context = Pick<BrowserFixtures, 'page' | 'expect' | 'aiSettings'>;

/** Opens one section from the sidebar, as the owner of an account would. */
async function openSection({ page, expect, aiSettings }: Context, section: string) {
  const dialog = aiSettings.dialog();

  await page.goto('/notes');
  await page.getByRole('button', { name: copy.Settings, exact: true }).click();
  await dialog.getByRole('navigation').getByRole('button', { name: section, exact: true }).click();
  // The dialog titles every section, and some sections repeat it as their own heading.
  await expect(dialog.getByRole('heading', { level: 2, name: section, exact: true })).toBeVisible();

  return dialog;
}

/** Settings close by key and by a press outside, give focus back and leave the rest alone. */
async function closesAlone(context: Context, opener: Locator, below?: Locator) {
  const { page, expect, aiSettings } = context;
  const url = page.url();
  const dialog = aiSettings.dialog();

  for (const close of [
    () => page.keyboard.press('Escape'),
    () => page.mouse.click(4, page.viewportSize()!.height / 2)
  ]) {
    await aiSettings.open(opener);

    await expect(dialog).not.toHaveAttribute('data-starting-style');
    await close();
    await expect(dialog).toBeHidden();

    if (below) await expect(below).toBeVisible();

    await expect(opener).toBeFocused();
    expect(page.url()).toBe(url);
  }
}

async function fillsTheScreen({ page, expect }: Pick<Context, 'page' | 'expect'>, dialog: Locator) {
  const { width, height } = page.viewportSize()!;

  await expect.poll(() => dialog.boundingBox()).toEqual({ x: 0, y: 0, width, height });
}

/** Every state in which the account runs nothing, and the sentences that explain it. */
const accountStates = [
  {
    screenshot: 'no-provider',
    account: null,
    provider: 'AiSettingsChatGpt',
    action: 'AiSettingsSignIn',
    reasons: ['AiModelNotConnected', 'AiModelNotConnectedDescription']
  },
  {
    screenshot: 'plan-off',
    account: { sharing: false },
    provider: 'AiSettingsChatGpt',
    action: 'AiSettingsAllowPlan',
    reasons: ['AiSettingsPlanOffDescription', 'AiModelPlanOff', 'AiModelPlanOffDescription']
  },
  {
    screenshot: 'sign-in-expired',
    account: {
      modelGrant: { provider: 'huggingface', accessToken: 'e2e-expired', expiresAt: 1 }
    },
    provider: 'AiSettingsHuggingFace',
    action: 'AiSettingsHuggingFaceSignIn',
    reasons: ['AiSettingsExpiredDescription', 'AiModelExpiredDescription']
  }
] as const;

/** The models a connected account offers, so its catalog never depends on the network. */
const releases = [
  { model: 'gpt-6-luna', text: 'Quick' },
  { model: 'gpt-6.1-sol', text: 'Current' }
];

test.describe('account', () => {
  test.use({ chatGpt: { chatGptReleases: releases } });

  test('Board AI settings account states', async ({
    page,
    rpc,
    study,
    expect,
    expectScreenshot,
    expectAccessibility,
    selectChatGptRelease,
    aiSettings
  }) => {
    await openSection({ page, expect, aiSettings }, copy.AiSettingsTitle);
    const dialog = page.getByRole('dialog');
    const capture = async (text: typeof copy | typeof catalogs.italian = copy) => {
      const tasks = dialog.getByRole('group', { name: text.AiSettingsTiny, exact: true });

      for (const { screenshot, account, provider, action, reasons } of accountStates) {
        if (account) await aiSettings.reconnect(account);
        else await rpc.client.auth.signOut({});

        await expectScreenshot(screenshot, {
          ready: async () => {
            await expect(dialog.getByRole('combobox')).toHaveText(text[provider]);

            for (const reason of reasons)
              await expect(dialog.getByText(text[reason], { exact: true })).toBeVisible();

            await expect(
              dialog.getByRole('button', { name: text[action], exact: true })
            ).toBeEnabled();
            await expect(tasks).toHaveCount(0);
          }
        });
      }

      await selectChatGptRelease('gpt-6.1-sol');
      await expectScreenshot('connected', { ready: () => expect(tasks).toBeVisible() });
    };

    await aiSettings.everywhere(capture);
    await aiSettings.reconnect({ sharing: false });
    await expect(dialog.getByText(copy.AiModelPlanOff, { exact: true })).toBeVisible();
    await expectAccessibility('plan-off');
    await study.settings({ language: Language.ITALIAN });
    await capture(catalogs.italian);
  });
});

test('Board AI settings key without a model', async ({
  page,
  rpc,
  expect,
  expectScreenshot,
  aiSettings
}) => {
  const dialog = await openSection({ page, expect, aiSettings }, copy.AiSettingsTitle);
  const notice = dialog.getByText(copy.AiModelKeyUnused.replace('{provider}', 'Anthropic'), {
    exact: true
  });
  const choose = dialog.getByRole('button', { name: copy.AiModelChoose, exact: true });
  const picker = page.getByRole('dialog', { name: copy.AiModelPickerTitle });
  const saved = page.locator('.ui-toast').filter({ hasText: copy.Saved });

  await dialog.getByRole('combobox', { name: copy.AiSettingsProvider, exact: true }).click();
  await page.getByRole('option', { name: 'Anthropic', exact: true }).click();
  await dialog.getByLabel(copy.AiSettingsApiKey, { exact: true }).fill('e2e-key');
  await dialog.getByRole('button', { name: copy.AiSettingsSaveKey, exact: true }).click();
  await expect(choose).toHaveCount(1);
  // Hovering pauses the close timer, so the notification stays put until it is dismissed.
  await saved.hover();
  await saved.getByRole('button', { name: copy.Close, exact: true }).click();
  await expect(saved).toHaveCount(0);
  await aiSettings.everywhere(async () => {
    await expectScreenshot('key-without-model', { ready: () => expect(notice).toBeVisible() });
  });

  await choose.click();
  await expect(picker).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(picker).toBeHidden();
  await expect(notice).toBeVisible();

  await rpc.client.auth.saveApiKey({ provider: 'anthropic', apiKey: null });
  await aiSettings.reconnect();
  await expect(notice).toBeHidden();
});

test('Board AI settings configuration unreadable', async ({
  page,
  liveReads,
  expect,
  expectScreenshot,
  aiSettings
}) => {
  await aiSettings.reconnect();
  const status = liveReads.fail('auth.status');
  const dialog = await openSection({ page, expect, aiSettings }, copy.AiSettingsTitle);
  const failure = dialog.getByText(copy.AiReadinessUnavailable, { exact: true });
  const retry = dialog.getByRole('button', { name: copy.Retry, exact: true });

  await aiSettings.everywhere(async () => {
    await expectScreenshot('configuration-unreadable', {
      ready: async () => {
        await expect(failure).toBeVisible();
        await expect(retry).toBeEnabled();
      }
    });
  });
  status.restore();
  await retry.click();
  await expect(failure).toBeHidden();
  await expect(
    dialog.getByRole('button', { name: copy.AiSettingsSignOut, exact: true })
  ).toBeEnabled();
});

test('Board AI settings writing notice', async ({ page, expect, expectScreenshot, aiSettings }) => {
  await openSection({ page, expect, aiSettings }, copy.SettingsAiBehavior);
  const dialog = page.getByRole('dialog');
  const capture = async (text: typeof copy | typeof catalogs.italian = copy) => {
    await expectScreenshot('writing-needs-provider', {
      ready: async () => {
        await expect(
          dialog.getByText(text.WorkspaceAiNeedsProvider, { exact: true })
        ).toBeVisible();
      }
    });
  };

  await aiSettings.everywhere(capture, { italian: true });

  const notice = dialog.getByText(copy.WorkspaceAiNeedsProvider, { exact: true });

  await dialog
    .getByRole('status')
    .filter({ hasText: copy.WorkspaceAiNeedsProvider })
    .getByRole('button', { name: copy.AiSettingsTitle, exact: true })
    .click();
  await expect(aiSettings.models()).toBeVisible();
  await expect(dialog).toHaveCount(1);
  await dialog
    .getByRole('navigation')
    .getByRole('button', { name: copy.SettingsAiBehavior, exact: true })
    .click();
  await expect(notice).toBeVisible();
  await aiSettings.reconnect();
  await expect(notice).toBeHidden();
});

test('Board AI settings over a page', async ({
  page,
  rpc,
  expect,
  expectScreenshot,
  aiSettings
}) => {
  const { project } = await biology(rpc, { sources: false });
  const main = page.getByRole('main');
  const opener = aiSettings.action(main);
  const dialog = aiSettings.dialog();

  await page.goto('/notes');
  await page.goto(`/projects/${project.id}/assistant`);
  await expect(main.getByText(copy.AiReadinessSetup, { exact: true })).toBeVisible();
  await closesAlone({ page, expect, aiSettings }, opener);
  await aiSettings.open(opener);
  await aiSettings.everywhere(async () => {
    await expectScreenshot('over-page', {
      ready: () => expect(aiSettings.models()).toBeVisible()
    });
  });
  await fillsTheScreen({ page, expect }, dialog);
  await dialog.getByRole('button', { name: copy.Close, exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();

  // Going back leaves the page with the settings that were open over it.
  await aiSettings.open(opener);
  await page.goBack();
  await expect(page).toHaveURL(/\/notes$/);
  await expect(dialog).toBeHidden();
  await page.goForward();
  await expect(opener).toBeVisible();
  await expect(dialog).toBeHidden();

  await aiSettings.open(opener);
  await aiSettings.reconnect();
  await page.keyboard.press('Escape');
  await expect(opener).toBeHidden();
});

test('Board AI settings over a creation dialog', async ({
  page,
  rpc,
  expect,
  expectScreenshot,
  aiSettings
}) => {
  const { project } = await biology(rpc);
  const creation = page.getByRole('dialog', { name: copy.PracticeGenerate, exact: true });
  const exam = creation.getByRole('radio', { name: copy.WrittenExam, exact: true });
  const opener = creation.getByRole('button', { name: copy.AiReadinessOpenSettings, exact: true });
  const dialog = aiSettings.dialog();

  await page.goto(`/projects/${project.id}/practice`);
  await page
    .getByRole('main')
    .getByRole('button', { name: copy.PracticeGenerate, exact: true })
    .click();
  await exam.click();
  await expect(exam).toBeChecked();
  await closesAlone({ page, expect, aiSettings }, opener, creation);
  await aiSettings.open(opener);
  await aiSettings.everywhere(async () => {
    await expectScreenshot('over-creation-dialog', {
      ready: () => expect(aiSettings.models()).toBeVisible()
    });
  });
  await fillsTheScreen({ page, expect }, dialog);
  await aiSettings.reconnect();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(creation).toBeVisible();
  await expect(exam).toBeChecked();
  await expect(opener).toBeHidden();
});

test.describe('paused work', () => {
  test.use({ aiEnabled: true });

  test('Board AI settings from activity details', async ({
    page,
    rpc,
    study,
    ai,
    expect,
    expectScreenshot,
    aiSettings
  }) => {
    const question = 'How many ATP does one glucose yield?';
    const answer = 'About 30 ATP per glucose.';
    const title = 'ATP yield';
    const reply = {
      id: assistantAgentNames.assistant,
      input: replyInputSchema,
      output: replyOutputSchema
    };
    const input = { messages: [{ role: 'user' as const, content: question }] };
    const { project } = await biology(rpc, { sources: false });
    const main = page.getByRole('main');

    await study.notes.connect();
    ai.failNext(reply, { input, error: new StudyError('config', 'The provider refused') });
    await page.goto(`/projects/${project.id}/assistant`);
    await main.getByRole('textbox', { name: copy.StudyChatMessage, exact: true }).fill(question);
    await main.getByRole('button', { name: copy.SendMessage, exact: true }).click();
    await expect(main.getByText(copy.AssistantSetupTitle)).toBeVisible();

    const chat = page.url();
    const dialog = await openSection({ page, expect, aiSettings }, copy.AiActivityTitle);
    const details = page.getByRole('dialog', { name: copy.AgentActivityDetails });
    const run = dialog.getByRole('button', {
      name: copy['workspace.task.conversation-reply'],
      exact: true
    });

    await run.click();
    await aiSettings.everywhere(async () => {
      await expectScreenshot('activity-details', {
        ready: () => expect(details.getByText(copy.NoteWaitConfig, { exact: true })).toBeVisible()
      });
    });

    // Settings are already below, so they show the models instead of opening a second time.
    await details.getByRole('button', { name: copy.AiSettingsTitle, exact: true }).click();
    await expect(details).toBeHidden();
    await expect(aiSettings.models()).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(1);

    ai.next(reply, { input, output: answer });
    study.notes.titleFromAnswer(question, answer, title);
    await aiSettings.reconnect();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await page.goto(chat);
    await expect(main.getByText(answer, { exact: true })).toBeVisible();
    await expect(main.getByText(title, { exact: true }).first()).toBeVisible();
  });
});
