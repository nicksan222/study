import { catalogs } from '@study/localization';

import { test } from './harness/index.ts';

const copy = catalogs.english;

const current = 'gpt-6.1-sol';

const newest = 'gpt-6.3-sol';

test.use({
  chatGpt: {
    chatGptReleases: [
      { model: 'gpt-6-luna', text: 'Quick' },
      { model: current, text: 'Current' },
      { model: newest, text: 'Newest' }
    ]
  }
});

test('Choosing a model lists what the account offers and keeps the choice', async ({
  page,
  rpc,
  expect,
  expectScreenshot,
  expectAccessibility,
  selectChatGptRelease
}) => {
  await selectChatGptRelease(newest);
  const before = await rpc.client.settings.llmSettings({});

  await page.goto('/notes');
  const settings = page.getByRole('dialog', { name: copy.Settings });
  const trigger = settings.getByRole('button', { name: copy.AiSettingsMedium });
  const openModels = async () => {
    await page.getByRole('button', { name: copy.Settings, exact: true }).click();
    await settings
      .getByRole('navigation')
      .getByRole('button', { name: copy.AiSettingsTitle, exact: true })
      .click();
  };

  await openModels();
  await trigger.click();
  const picker = page.getByRole('dialog', { name: copy.AiModelPickerTitle });
  const models = picker.getByRole('option');
  const choice = models.filter({ hasText: newest });

  await expect(models).toHaveCount(3);
  await expect(models.filter({ hasText: current })).toHaveAttribute('aria-selected', 'true');
  // The popup opens under the resting pointer, so what it hovers depends on when Chromium looks.
  await picker.getByRole('searchbox').hover();
  await expectScreenshot('models-available', { ready: () => expect(choice).toBeVisible() });
  await expectAccessibility('models-available');

  await picker.getByRole('searchbox').fill('nothing like this');
  await expect(models).toHaveCount(0);
  await picker.getByRole('button', { name: copy.AiModelShowAll }).click();
  await expect(models).toHaveCount(3);
  await expect(picker.getByRole('searchbox')).toBeFocused();

  await choice.focus();
  await page.keyboard.press('Enter');
  await expect(choice).toHaveAttribute('aria-selected', 'true');
  await expect
    .poll(async () => (await rpc.client.settings.llmSettings({})).medium.model)
    .toBe(newest);
  await page.keyboard.press('Escape');
  await expect(picker).toBeHidden();
  await expect(trigger).toBeFocused();

  await trigger.click();
  await picker.getByRole('button', { name: copy.AiModelConnect }).click();
  await expect(picker).toBeHidden();
  await expect(
    settings.getByRole('combobox', { name: copy.AiSettingsProvider, exact: true })
  ).toBeFocused();
  await expectScreenshot('provider-connected', { ready: () => expect(trigger).toBeEnabled() });
  await expectAccessibility('provider-connected');

  await page.reload();
  await openModels();
  await expect(trigger).toContainText(newest);
  const after = await rpc.client.settings.llmSettings({});

  expect([after.tiny, after.smart]).toEqual([before.tiny, before.smart]);
});
