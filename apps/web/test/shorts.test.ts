import { expect, test } from 'playwright/test';

import { askAssistant, routeProvider, signIn } from './assistant';
import { copy, finishSetup } from './setup';

const code = `return study.shorts.compose({
  title: 'Why cells need energy',
  style: 'notebook',
  scenes: [
    { scene: 'bold_claim', say: 'Your cells never sleep.', claim: 'Your cells never sleep' },
    { scene: 'takeaway', say: 'No energy, no life.', takeaway: 'No energy, no life', symbol: 'leaf' }
  ]
});`;

test('The browser draws a short on its own and plays it after a reload', async ({
  page,
  context
}) => {
  const results = await routeProvider(context, code, 'Your short is on its way.');

  await page.goto('notes');
  await finishSetup(page);
  await signIn(page);
  await askAssistant(page, 'Make a short about cells.');
  await expect.poll(() => results).toEqual([expect.stringContaining('requestId')]);

  await page.goto('practice/shorts');
  const video = page
    .getByRole('feed', { name: copy.Shorts, exact: true })
    .getByLabel('Why cells need energy', { exact: true })
    .locator('video');

  await expect(video).toHaveJSProperty('readyState', 4, { timeout: 60_000 });
  await expect(video).toHaveJSProperty('videoWidth', 720);
  await expect(video).toHaveJSProperty('videoHeight', 1280);

  await page.reload();
  await expect(video).toHaveJSProperty('readyState', 4);
});
