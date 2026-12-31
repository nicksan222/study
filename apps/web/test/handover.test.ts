import { expect, test } from 'playwright/test';

import { copy, finishSetup } from './setup';

test('A page waits for the library while the one before it is still closing', async ({
  page,
  context
}) => {
  await page.goto('notes');
  await finishSetup(page);

  const next = await context.newPage();
  const waiting = () =>
    next.evaluate(async () => (await navigator.locks.query()).pending!.map(({ name }) => name));

  await next.goto('notes');
  await expect.poll(waiting).toEqual(['study:/library.db']);
  await page.close();

  await expect(next.getByRole('textbox', { name: copy.NoteCompose, exact: true })).toBeVisible();
});
