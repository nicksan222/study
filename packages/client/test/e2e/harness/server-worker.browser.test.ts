import { catalogs } from '@study/localization';
import { spawnScopedProcess, testPolicy } from '@study/server/testing/support';
import { preview } from 'vite-plus';

import { test } from './index.ts';

const copy = catalogs.english;

const configFile = Bun.fileURLToPath(new URL('../../../vite.config.ts', import.meta.url));

/** Builds the client in worker mode, which bundles the server worker beside it. */
async function buildWorkerClient(outDir: string): Promise<void> {
  await using build = spawnScopedProcess(
    [process.execPath, '--bun', 'vp', 'build', '--mode', 'worker', '--outDir', outDir],
    {
      cwd: Bun.fileURLToPath(new URL('../../..', import.meta.url)),
      timeout: testPolicy.processTimeout,
      stdout: 'ignore',
      stderr: 'pipe'
    }
  );

  if ((await build.exited) !== 0) throw new Error(await new Response(build.stderr).text());
}

test('the web client runs on the server worker and keeps its data across a reload', async ({
  page,
  resources,
  expect
}, info) => {
  const outDir = info.outputPath('worker-client');

  await buildWorkerClient(outDir);
  const web = await preview({
    configFile,
    mode: 'worker',
    build: { outDir },
    preview: { host: '127.0.0.1', port: 0, strictPort: false }
  });

  resources.manage(web);
  const address = web.httpServer.address();

  if (!address || typeof address === 'string') throw new Error('Vite did not open a TCP port');

  // No Study HTTP server runs, so any call that left the browser would reach this origin.
  const httpCalls: string[] = [];

  page.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/rpc')) httpCalls.push(request.url());
  });
  await page.goto(`http://127.0.0.1:${address.port}/notes`);

  for (const name of [copy.OnboardingWelcomeTitle, copy.GeneralSettingsLanguage, copy.ColorScheme])
    await page
      .getByRole('dialog', { name, exact: true })
      .getByRole('button', { name: copy.OnboardingNext, exact: true })
      .click();

  await page
    .getByRole('dialog', { name: copy.OnboardingSubjectsTitle, exact: true })
    .getByRole('textbox', { name: copy.OnboardingFirstSubject })
    .fill('Worker sentinel');
  await page
    .getByRole('dialog', { name: copy.OnboardingSubjectsTitle, exact: true })
    .getByRole('button', { name: copy.OnboardingNext, exact: true })
    .click();

  for (const name of [
    copy.OnboardingNotesTitle,
    copy.OnboardingPagesTitle,
    copy.OnboardingWorkflowTitle
  ])
    await page
      .getByRole('dialog', { name, exact: true })
      .getByRole('button', { name: copy.OnboardingNext, exact: true })
      .click();

  const finish = page
    .getByRole('dialog', { name: copy.OnboardingConnectTitle, exact: true })
    .getByRole('button', { name: copy.OnboardingFinish, exact: true });

  await finish.click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // A reload ends the worker; the next one reopens the database in the origin private file system.
  await page.reload();
  const picker = page.getByRole('combobox', { name: copy.ChooseProject });

  await picker.click();
  await expect(page.getByRole('option', { name: 'Worker sentinel', exact: true })).toBeVisible();
  await expect(page.getByRole('dialog', { name: copy.OnboardingWelcomeTitle })).toHaveCount(0);
  expect(httpCalls).toEqual([]);
});
