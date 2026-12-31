import { expect, test } from 'playwright/test';

import { askAssistant, routeProvider, signIn } from './assistant';
import { copy, finishSetup } from './setup';

const code = `await study.projects.create({ name: 'Physics' });
const { items } = await study.projects.list({ limit: 10 });
return items.map(({ name }) => name);`;

const reply = 'Physics is ready.';

test('The Assistant runs its code in the browser and changes data', async ({ page, context }) => {
  const results = await routeProvider(context, code, reply);

  await page.goto('notes');
  await finishSetup(page);
  await signIn(page);
  await askAssistant(page, 'Create a Physics subject.');

  await expect(
    page.getByRole('article', { name: copy.Assistant }).getByText(reply, { exact: true })
  ).toBeVisible();
  expect(results).toEqual([expect.stringContaining('Physics')]);
});
