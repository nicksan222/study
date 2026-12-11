import { catalogs, createLocalization } from '@study/localization';
import { Language, LlmProvider } from '@study/server/api';
import type { Page } from 'playwright';

import { test } from './harness/index.ts';
import type { BrowserFixtures } from './harness/index.ts';

const earlier = { model: 'gpt-6.1-sol', title: 'Cell Study' };

const newer = { model: 'gpt-6.2-sol', title: 'Cell Division' };

const latest = { model: 'gpt-6.3-sol', title: 'Chromosome Division' };

const english = catalogs.english;

const italian = catalogs.italian;

function afterFrame() {
  return new Promise<boolean>((resolve) => {
    requestAnimationFrame(() => resolve(true));
  });
}

/** Resolves when the reloaded window has read the pending model update notices. */
function waitForNoticeSnapshot(page: Page) {
  return page.waitForResponse(
    (response) => new URL(response.url()).pathname === '/rpc/settings/modelUpdates' && response.ok()
  );
}

/** Points the tiny tier at the earlier release and returns a note whose title can be regenerated. */
async function prepareModelUpdate({ rpc, expect }: Pick<BrowserFixtures, 'rpc' | 'expect'>) {
  const note = await rpc.client.notes.createUntitledNote({
    initialMessage: { text: 'Mitosis produces two daughter cells.' }
  });
  const configured = await rpc.client.settings.llmSettings({});

  await rpc.client.settings.saveLlmSettings({
    ...configured,
    tiny: { provider: LlmProvider.CHAT_GPT, model: earlier.model },
    medium: { provider: 'deepseek' },
    smart: { provider: 'deepseek' }
  });
  const generateTitle = async () => {
    const request = await rpc.client.notes.requestTitle({ noteId: note.id });

    await expect
      .poll(async () => {
        const { items } = await rpc.client.workflows.executions({
          correlationId: request.requestId,
          limit: 1
        });

        return items[0]?.outcome;
      })
      .toBe('success');
  };

  return { note, generateTitle };
}

const versions = { previous: earlier.model, model: newer.model };

test.use({
  modelUpdateNotices: true,
  chatGpt: {
    chatGptReleases: [
      { model: earlier.model, text: earlier.title },
      { model: newer.model, text: newer.title },
      { model: latest.model, text: latest.title }
    ]
  }
});

test('New model version appears once and stays dismissed', async ({
  page,
  rpc,
  expect,
  expectScreenshot,
  selectChatGptRelease
}) => {
  const { note, generateTitle } = await prepareModelUpdate({ rpc, expect });
  const settings = await rpc.client.settings.appSettings({});

  await page.goto(`/notes/${note.id}`);
  const viewport = page.locator('.ui-toast-viewport');
  const notebookScroll = page.locator('[data-notebook-scroll-host]');
  const title = (text: string) => page.getByText(text, { exact: true }).first();
  const announcement = viewport.getByText(english.ModelUpdateAvailable, { exact: true });

  await selectChatGptRelease(earlier.model);
  await generateTitle();
  expect(await rpc.client.settings.modelUpdates({})).toEqual([]);
  await expect(announcement).toHaveCount(0);
  await expectScreenshot('before-update', {
    scrollToEnd: notebookScroll,
    ready: () => expect(title(earlier.title)).toBeVisible()
  });

  await selectChatGptRelease(newer.model);
  await generateTitle();
  await expect(title(earlier.title)).toBeVisible();
  expect((await rpc.client.settings.llmSettings({})).tiny.model).toBe(earlier.model);
  const description = createLocalization('english').t('ModelUpdateOffer', {
    ...versions,
    tier: english.AiSettingsTiny
  });

  await expectScreenshot('updated', {
    scrollToEnd: notebookScroll,
    ready: () => expect(viewport.getByText(description, { exact: true })).toBeVisible()
  });

  await rpc.client.settings.saveAppSettings({ ...settings, language: Language.ITALIAN });
  const italianDescription = createLocalization('italian').t('ModelUpdateOffer', {
    ...versions,
    tier: italian.AiSettingsTiny
  });

  await expect(viewport.getByText(italianDescription, { exact: true })).toBeInViewport({
    ratio: 1
  });
  await page.keyboard.press('F6');
  await expect(viewport).toBeFocused();
  await viewport.getByRole('button', { name: italian.Close, exact: true }).press('Enter');
  await expect.poll(() => rpc.client.settings.modelUpdates({})).toEqual([]);
  await generateTitle();
  expect(await rpc.client.settings.modelUpdates({})).toEqual([]);
  const loadedNotice = waitForNoticeSnapshot(page);

  await page.reload();
  await loadedNotice;
  await page.waitForFunction(afterFrame);
  await page.waitForFunction(afterFrame);
  await expect(page.locator('html')).toHaveAttribute('lang', 'it');
  await expectScreenshot('dismissed-after-reload', {
    ready: async () => {
      await expect(title(earlier.title)).toBeVisible();
      await expect(viewport.getByText(italian.ModelUpdateAvailable, { exact: true })).toHaveCount(
        0
      );
    }
  });
  await selectChatGptRelease(latest.model);
  await viewport.getByRole('button', { name: italian.ModelUpdateAction }).click();
  await expect
    .poll(async () => (await rpc.client.settings.llmSettings({})).tiny.model)
    .toBe(latest.model);
  await generateTitle();
  await expect(title(latest.title)).toBeVisible();
});

test.describe('On a phone', () => {
  test.use({ device: 'phone' });

  test('New model version notice fits a phone in Italian', async ({
    page,
    rpc,
    expect,
    expectScreenshot,
    selectChatGptRelease
  }) => {
    const { note, generateTitle } = await prepareModelUpdate({ rpc, expect });
    const settings = await rpc.client.settings.appSettings({});

    await rpc.client.settings.saveAppSettings({ ...settings, language: Language.ITALIAN });
    await page.goto(`/notes/${note.id}`);
    const viewport = page.locator('.ui-toast-viewport');

    await selectChatGptRelease(earlier.model);
    await generateTitle();
    await selectChatGptRelease(newer.model);
    await generateTitle();
    const description = createLocalization('italian').t('ModelUpdateOffer', {
      ...versions,
      tier: italian.AiSettingsTiny
    });

    await expectScreenshot('updated', {
      ready: () =>
        expect(viewport.getByText(description, { exact: true })).toBeInViewport({ ratio: 1 })
    });
    await page.keyboard.press('F6');
    await expect(viewport).toBeFocused();
    await viewport.getByRole('button', { name: italian.Close, exact: true }).press('Enter');
    await expect.poll(() => rpc.client.settings.modelUpdates({})).toEqual([]);
  });
});
