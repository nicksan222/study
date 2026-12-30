import { expect, test } from 'playwright/test';
import type { Locator } from 'playwright/test';

import { askAssistant, routeProvider, signIn } from './assistant';
import { copy, finishSetup } from './setup';

const code = `const { id: projectId } = await study.projects.create({ name: 'Biology' });
await study.shorts.compose({
  projectId,
  title: 'Why cells need energy',
  style: 'notebook',
  scenes: [
    { scene: 'bold_claim', say: 'Your cells never sleep.', claim: 'Your cells never sleep' },
    { scene: 'takeaway', say: 'No energy, no life.', takeaway: 'No energy, no life', symbol: 'leaf' }
  ]
});
return 'project ' + projectId;`;

const createdProject = /project ([\w-]+)/;

/** How many colours the shown frame has; a video that was never drawn on has one or two. */
const coloursIn = (video: Locator) =>
  video.evaluate((element: HTMLVideoElement) => {
    const context = new OffscreenCanvas(90, 160).getContext('2d')!;

    context.drawImage(element, 0, 0, 90, 160);

    return new Set(new Uint32Array(context.getImageData(0, 0, 90, 160).data.buffer)).size;
  });

test('The browser draws a short on its own and plays it after a reload', async ({
  page,
  context
}) => {
  const results = await routeProvider(context, code, 'Your short is on its way.');

  await page.goto('notes');
  await finishSetup(page);
  await signIn(page);
  await askAssistant(page, 'Make a short about cells.');
  await expect.poll(() => results).toEqual([expect.stringMatching(createdProject)]);

  await page.goto('practice/shorts');
  const video = page
    .getByRole('feed', { name: copy.Shorts, exact: true })
    .getByLabel('Why cells need energy', { exact: true })
    .locator('video');

  await expect(video).toHaveJSProperty('readyState', 4, { timeout: 60_000 });
  await expect(video).toHaveJSProperty('videoWidth', 720);
  await expect(video).toHaveJSProperty('videoHeight', 1280);
  await expect.poll(() => coloursIn(video)).toBeGreaterThan(20);

  await page.reload();
  await expect(video).toHaveJSProperty('readyState', 4);

  await page.goto(`practice/shorts?project=${createdProject.exec(String(results[0]))![1]}`);
  await page.getByRole('button', { name: copy.ShortsCreate, exact: true }).first().click();
  await expect(page.getByRole('dialog').getByText(copy.ShortsSilent)).toBeVisible();
});
