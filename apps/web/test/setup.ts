import { catalogs } from '@study/localization';
import { expect } from 'playwright/test';
import type { Page } from 'playwright/test';

export const copy = catalogs.english;

export async function finishSetup(page: Page) {
  const welcome = page.getByRole('dialog', { name: copy.OnboardingWelcomeTitle, exact: true });

  await expect(welcome.getByRole('textbox', { name: copy.OnboardingUsername })).toHaveValue(
    /^[a-z]+-[a-z]+-[a-z0-9]+$/
  );

  for (const name of [
    copy.OnboardingWelcomeTitle,
    copy.GeneralSettingsLanguage,
    copy.ColorScheme,
    copy.OnboardingSubjectsTitle,
    copy.OnboardingNotesTitle,
    copy.OnboardingPagesTitle,
    copy.OnboardingWorkflowTitle
  ]) {
    await page
      .getByRole('dialog', { name, exact: true })
      .getByRole('button', { name: copy.OnboardingNext, exact: true })
      .click();
  }

  const account = page.getByRole('dialog', { name: copy.OnboardingConnectTitle, exact: true });

  await account.getByRole('button', { name: copy.OnboardingFinish, exact: true }).click();
  await expect(account).toBeHidden();
}
