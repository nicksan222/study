import { catalogs } from '@study/localization';
import { test } from '@study/testing';
import type { Page } from 'playwright';

const copy = catalogs.english;

test.browser.use({ firstRun: true });

async function advance(page: Page, from: readonly string[]) {
  for (const name of from)
    await page
      .getByRole('dialog', { name, exact: true })
      .getByRole('button', { name: copy.OnboardingNext, exact: true })
      .click();
}

test.browser.stable('Parity onboarding welcome', async ({ page, expect, expectScreenshot }) => {
  await page.goto('/notes');
  const language = page
    .getByRole('dialog', { name: copy.OnboardingWelcomeTitle, exact: true })
    .getByRole('combobox', { name: copy.GeneralSettingsLanguage });

  await expectScreenshot('OnboardingWelcome', {
    target: 'viewport',
    ready: () => expect(language).toBeVisible()
  });
  await expectScreenshot('OnboardingWelcome', {
    target: 'viewport',
    theme: 'light',
    ready: () => expect(language).toBeVisible()
  });
  await expectScreenshot('OnboardingWelcomeTablet', {
    target: 'viewport',
    ready: () => expect(language).toBeVisible()
  });
  await expectScreenshot('OnboardingWelcomePhone', {
    target: 'viewport',
    ready: () => expect(language).toBeVisible()
  });
});

test.browser.stable('Parity onboarding subjects', async ({ page, expect, expectScreenshot }) => {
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
  await expectScreenshot('OnboardingSubjects', {
    target: 'viewport',
    ready: () => expect(name).toBeFocused()
  });
  await expectScreenshot('OnboardingSubjects', {
    target: 'viewport',
    theme: 'light',
    ready: () => expect(name).toBeFocused()
  });
  await expectScreenshot('OnboardingSubjectsTablet', {
    target: 'viewport',
    ready: () => expect(name).toBeFocused()
  });
  await expectScreenshot('OnboardingSubjectsPhone', {
    target: 'viewport',
    ready: () => expect(name).toHaveValue('Biology')
  });
});

test.browser.stable('Parity onboarding provider', async ({ page, expect, expectScreenshot }) => {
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

  await expectScreenshot('Onboarding', {
    target: 'viewport',
    ready: () => expect(signIn).toBeEnabled()
  });
  await expectScreenshot('Onboarding', {
    target: 'viewport',
    theme: 'light',
    ready: () => expect(signIn).toBeEnabled()
  });
  await expectScreenshot('OnboardingTablet', {
    target: 'viewport',
    ready: () => expect(signIn).toBeEnabled()
  });
  await expectScreenshot('OnboardingPhone', {
    target: 'viewport',
    ready: () => expect(signIn).toBeEnabled()
  });
});
