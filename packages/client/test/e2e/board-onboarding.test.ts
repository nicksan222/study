import { catalogs } from '@study/localization';
import { Appearance } from '@study/server/api';
import type { Page } from 'playwright';

import { test } from './harness/index.ts';

const copy = catalogs.english;

test.use({ firstRun: true });

// A fresh install starts dark; following the emulated theme lets setTheme capture light screens.
test.beforeEach(async ({ rpc }) => {
  const settings = await rpc.client.settings.appSettings({});

  await rpc.client.settings.saveAppSettings({
    ...settings,
    appearance: Appearance.SYSTEM,
    username: 'amber-otter-26'
  });
});

async function advance(page: Page, from: readonly string[]) {
  for (const name of from)
    await page
      .getByRole('dialog', { name, exact: true })
      .getByRole('button', { name: copy.OnboardingNext, exact: true })
      .click();
}

test('Board onboarding welcome', async ({
  page,
  expect,
  expectScreenshot,
  setDevice,
  setTheme
}) => {
  await page.goto('/notes');
  await expect(page.getByRole('textbox', { name: copy.OnboardingUsername })).toHaveValue(
    'amber-otter-26'
  );
  const language = page
    .getByRole('dialog', { name: copy.OnboardingWelcomeTitle, exact: true })
    .getByRole('combobox', { name: copy.GeneralSettingsLanguage });

  await expectScreenshot('onboarding-welcome', {
    ready: () => expect(language).toBeVisible()
  });
  await setTheme('light');
  await expectScreenshot('onboarding-welcome', {
    ready: () => expect(language).toBeVisible()
  });
  await setTheme('dark');
  await setDevice('tablet');
  await expectScreenshot('onboarding-welcome', {
    ready: () => expect(language).toBeVisible()
  });
  await setDevice('phone');
  await expectScreenshot('onboarding-welcome', {
    ready: () => expect(language).toBeVisible()
  });
  await language.press('Enter');
  await page.getByRole('option', { name: copy.ItalianOwnName, exact: true }).click();
  await expect(
    page.getByRole('combobox', { name: catalogs.italian.GeneralSettingsLanguage })
  ).toBeFocused();
});

test('Board onboarding subjects', async ({
  page,
  expect,
  expectScreenshot,
  setDevice,
  setTheme
}) => {
  await page.goto('/notes');
  await advance(page, [
    copy.OnboardingWelcomeTitle,
    copy.GeneralSettingsLanguage,
    copy.ColorScheme
  ]);
  const name = page
    .getByRole('dialog', { name: copy.OnboardingSubjectsTitle, exact: true })
    .getByRole('textbox', { name: copy.OnboardingFirstSubject });

  await name.fill('Biology');
  await expectScreenshot('onboarding-subjects', {
    ready: () => expect(name).toBeFocused()
  });
  await setTheme('light');
  await expectScreenshot('onboarding-subjects', {
    ready: () => expect(name).toBeFocused()
  });
  await setTheme('dark');
  await setDevice('tablet');
  await expectScreenshot('onboarding-subjects', {
    ready: () => expect(name).toBeFocused()
  });
  await setDevice('phone');
  await expectScreenshot('onboarding-subjects', {
    ready: () => expect(name).toHaveValue('Biology')
  });
});

test('Board onboarding provider', async ({
  page,
  expect,
  expectScreenshot,
  setDevice,
  setTheme
}) => {
  await page.goto('/notes');
  await advance(page, [
    copy.OnboardingWelcomeTitle,
    copy.GeneralSettingsLanguage,
    copy.ColorScheme,
    copy.OnboardingSubjectsTitle,
    copy.OnboardingNotesTitle,
    copy.OnboardingPagesTitle,
    copy.OnboardingWorkflowTitle
  ]);
  const signIn = page
    .getByRole('dialog', { name: copy.OnboardingConnectTitle, exact: true })
    .getByRole('button', { name: copy.AiSettingsSignIn, exact: true });

  await expectScreenshot('onboarding', {
    ready: () => expect(signIn).toBeEnabled()
  });
  await setTheme('light');
  await expectScreenshot('onboarding', {
    ready: () => expect(signIn).toBeEnabled()
  });
  await setTheme('dark');
  await setDevice('tablet');
  await expectScreenshot('onboarding', {
    ready: () => expect(signIn).toBeEnabled()
  });
  await setDevice('phone');
  await expectScreenshot('onboarding', {
    ready: () => expect(signIn).toBeEnabled()
  });
});
