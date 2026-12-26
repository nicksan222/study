import { expect, test } from 'playwright/test';
import type { Page } from 'playwright/test';

import { copy, finishSetup } from './setup';

async function writeNote(page: Page, title: string) {
  await page.goto('notes');
  await page
    .getByRole('textbox', { name: copy.NoteCompose, exact: true })
    .fill(`${title}\n\nWritten before the restore.`);
  await expect(page).toHaveURL(/\/notes\/\d+$/);
  await expect(page.getByRole('textbox', { name: copy.NotePageEditor, exact: true })).toBeVisible();
}

async function openBackups(page: Page) {
  await page.goto('settings');
  await page.getByRole('button', { name: copy.DataSettingsTitle, exact: true }).click();
  await expect(page.getByRole('button', { name: copy.DataCreate, exact: true })).toBeVisible();
}

test('A downloaded backup replaces the library when the app reloads', async ({ page }) => {
  await page.goto('notes');
  await finishSetup(page);
  await writeNote(page, 'River garden field notebook');
  await openBackups(page);
  await expect(page.getByText(copy.DataSiteDataWarning, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: copy.DataCreate, exact: true }).click();
  const downloaded = page.waitForEvent('download');

  await page.getByRole('button', { name: copy.DataDownload, exact: true }).click();
  const file = await (await downloaded).path();

  await page.getByRole('button', { name: copy.DataDelete, exact: true }).click();
  const deletion = page.getByRole('alertdialog', { name: copy.DataDelete, exact: true });

  await deletion.getByRole('textbox').fill(copy.DeleteConfirmationWord);
  await deletion.getByRole('button', { name: copy.DataDelete, exact: true }).click();
  await expect(page.getByText(copy.DataEmptyTitle, { exact: true })).toBeVisible();

  await writeNote(page, 'Written after the backup');
  await openBackups(page);
  const picker = page
    .locator('input[type="file"]')
    .and(page.getByLabel(copy.DataImport, { exact: true }));

  await expect(picker).toBeEnabled();
  await picker.setInputFiles({
    name: 'library.studybackup',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(await Bun.file(file).arrayBuffer())
  });
  await page.getByRole('button', { name: copy.DataPreview, exact: true }).click();
  const restore = page.getByRole('alertdialog', { name: copy.DataPreview, exact: true });

  await restore.getByRole('textbox').fill(copy.DataRestoreConfirmationWord);
  await restore.getByRole('button', { name: copy.DataAccept, exact: true }).click();
  await expect(restore).toBeHidden();
  await page.getByRole('button', { name: copy.DataReload, exact: true }).click();

  await openBackups(page);
  await expect(page.getByText(copy.DataStateapplied, { exact: true })).toBeVisible();
  await expect(page.getByText(copy.DataRecovery, { exact: true })).toBeVisible();

  await page.getByRole('button', { name: copy.DataPreview, exact: true }).click();
  const first = page.getByRole('alertdialog', { name: copy.DataDiscardFirst, exact: true });

  await first.getByRole('textbox').fill(copy.DeleteConfirmationWord);
  await first.getByRole('button', { name: copy.DataDiscardContinue, exact: true }).click();
  await expect(first).toBeHidden();
  await expect(restore).toBeVisible();
  await restore.getByRole('button', { name: copy.Cancel, exact: true }).click();
  await expect(page.getByText(copy.DataRecovery, { exact: true })).toHaveCount(0);
  await page.goto('notes');
  await expect(page.getByText('River garden field notebook').first()).toBeVisible();
  await expect(page.getByText('Written after the backup')).toHaveCount(0);
});
