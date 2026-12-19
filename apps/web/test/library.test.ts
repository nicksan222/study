import { catalogs } from '@study/localization';
import { expect, test } from 'playwright/test';
import type { Page } from 'playwright/test';

const copy = catalogs.english;

async function finishSetup(page: Page) {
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

test('The library lives in the browser and survives a reload', async ({ page }) => {
  await page.goto('/notes');
  await finishSetup(page);

  await page
    .getByRole('textbox', { name: copy.NoteCompose, exact: true })
    .fill('River garden field notebook\n\nThe water level was low this morning.');
  await expect(page).toHaveURL(/\/notes\/\d+$/);
  const editor = page.getByRole('textbox', { name: copy.NotePageEditor, exact: true });

  await expect(editor).toContainText('The water level was low this morning.');
  await expect(page.getByRole('status').filter({ hasText: copy.Saved })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(editor).toContainText('The water level was low this morning.');
});
