import { catalogs } from '@study/localization';

import { test } from './index.ts';

const copy = catalogs.english;

test('another test file has fresh browser storage and SQLite rows', async ({
  page,
  rpc,
  expect
}) => {
  expect((await rpc.client.notes.list({ limit: 10 })).items).toHaveLength(0);
  await page.goto('/notes');
  await expect(page.getByRole('textbox', { name: copy.NoteCompose })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('sentinel'))).toBeNull();
  await expect(page.getByText('Isolation sentinel', { exact: true })).toHaveCount(0);
});
