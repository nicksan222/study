import { catalogs } from '@study/localization';
import { spawnScopedProcess, temporaryDirectory, testPolicy } from '@study/server/testing/support';
import type { Page } from 'playwright';
import { preview } from 'vite-plus';

import { test as harness } from './index.ts';
import type { BrowserFixtures } from './index.ts';

const copy = catalogs.english;

// Each test owns a fresh origin, while its immutable production assets can be built once.
const test = harness.extend<{}, { workerBuild: string }>({
  baseURL: async ({ browserName: _browserName }, provide) => provide(undefined),
  workerBuild: [
    async ({ browserName: _browserName }, provide) => {
      await using directory = await temporaryDirectory({ prefix: 'study worker ' });

      await buildWorkerClient(directory.path);
      await provide(directory.path);
    },
    { scope: 'worker' }
  ]
});

/** The copy of one language, which the steps below read their controls in. */
type Words = (typeof catalogs)[keyof typeof catalogs];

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

/** Serves a worker-mode build of the client with Vite preview, without a Study HTTP server. */
async function serveWorkerClient(
  outDir: string,
  resources: BrowserFixtures['resources']
): Promise<string> {
  const web = await preview({
    configFile,
    mode: 'worker',
    build: { outDir },
    preview: { host: '127.0.0.1', port: 0, strictPort: false }
  });

  resources.manage(web);
  const address = web.httpServer.address();

  if (!address || typeof address === 'string') throw new Error('Vite did not open a TCP port');

  return `http://127.0.0.1:${address.port}/notes`;
}

async function onboard(page: Page, subject: string, words: Words = copy): Promise<void> {
  for (const name of [
    words.OnboardingWelcomeTitle,
    words.GeneralSettingsLanguage,
    words.ColorScheme
  ])
    await page
      .getByRole('dialog', { name, exact: true })
      .getByRole('button', { name: words.OnboardingNext, exact: true })
      .click();

  await page
    .getByRole('dialog', { name: words.OnboardingSubjectsTitle, exact: true })
    .getByRole('textbox', { name: words.OnboardingFirstSubject })
    .fill(subject);
  await page
    .getByRole('dialog', { name: words.OnboardingSubjectsTitle, exact: true })
    .getByRole('button', { name: words.OnboardingNext, exact: true })
    .click();

  for (const name of [
    words.OnboardingNotesTitle,
    words.OnboardingPagesTitle,
    words.OnboardingWorkflowTitle
  ])
    await page
      .getByRole('dialog', { name, exact: true })
      .getByRole('button', { name: words.OnboardingNext, exact: true })
      .click();

  await page
    .getByRole('dialog', { name: words.OnboardingConnectTitle, exact: true })
    .getByRole('button', { name: words.OnboardingFinish, exact: true })
    .click();
}

/** Opens the subject picker, shown in `words`, and expects `subject` among its options. */
async function expectSubject(
  page: Page,
  subject: string,
  expect: BrowserFixtures['expect'],
  words: Words = copy
) {
  await page.getByRole('combobox', { name: words.ChooseProject }).click();
  await expect(page.getByRole('option', { name: subject, exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
}

test('the web client runs on the server worker and keeps its data across a reload', async ({
  page,
  resources,
  workerBuild,
  expect
}) => {
  const url = await serveWorkerClient(workerBuild, resources);

  // No Study HTTP server runs, so any call that left the browser would reach this origin.
  const httpCalls: string[] = [];

  page.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/rpc')) httpCalls.push(request.url());
  });
  await page.goto(url);
  await onboard(page, 'Worker sentinel');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // A reload ends the worker; the next one reopens the database in the origin private file system.
  await page.reload();
  await expectSubject(page, 'Worker sentinel', expect);
  await expect(page.getByRole('dialog', { name: copy.OnboardingWelcomeTitle })).toHaveCount(0);
  expect(httpCalls).toEqual([]);
});

test('retry reloads a failed server worker and boots a new one', async ({
  page,
  resources,
  workerBuild,
  expect
}) => {
  const url = await serveWorkerClient(workerBuild, resources);

  await page.route('**/worker.js', (route) => route.abort(), { times: 1 });
  await page.goto(url);
  await page.getByRole('button', { name: copy.ServerConnectionRetry }).click();
  const welcome = page.getByRole('dialog');

  await welcome.waitFor();
  await expect(welcome).toHaveAccessibleName(copy.OnboardingWelcomeTitle);
});

test('a second tab waits while another tab holds the database, then takes it over', async ({
  context,
  page,
  resources,
  workerBuild,
  expect
}) => {
  const url = await serveWorkerClient(workerBuild, resources);

  await page.goto(url);
  await onboard(page, 'First tab');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // Pages of one context share the origin's storage and locks, like two tabs of one browser.
  const second = await context.newPage();
  const elsewhere = second.getByRole('alert').filter({
    has: second.getByRole('heading', { name: copy.ServerConnectionElsewhereTitle, exact: true })
  });

  await second.goto(url);
  await expect(elsewhere).toBeVisible();
  await expect(second.getByText(copy.ServerConnectionTitle, { exact: true })).toHaveCount(0);

  // The waiting tab never opens the database, so the first keeps working.
  await expectSubject(page, 'First tab', expect);

  await page.close();
  await expect(elsewhere).toHaveCount(0);
  await expectSubject(second, 'First tab', expect);
  await expect(second.getByRole('dialog', { name: copy.OnboardingWelcomeTitle })).toHaveCount(0);
});

test('a waiting tab uses the language saved here, else the browser one', async ({
  browser,
  context,
  page,
  resources,
  workerBuild,
  expect
}) => {
  const url = await serveWorkerClient(workerBuild, resources);
  const italian = catalogs.italian;
  const waiting = (tab: Page, title: string) =>
    tab.getByRole('alert').filter({ has: tab.getByRole('heading', { name: title, exact: true }) });

  // An Italian browser waits in the English its library saved, and in Italian before any is saved.
  await using visitor = await browser.newContext({ locale: 'it-IT' });
  const holder = await visitor.newPage();
  const visiting = await visitor.newPage();

  await holder.goto(url);
  await holder
    .getByRole('dialog', { name: italian.OnboardingWelcomeTitle, exact: true })
    .getByRole('combobox', { name: italian.GeneralSettingsLanguage })
    .click();
  await holder.getByRole('option', { name: copy.EnglishOwnName, exact: true }).click();
  await onboard(holder, 'English library');
  await expect(holder.getByRole('dialog')).toHaveCount(0);
  await visiting.goto(url);
  await expect(waiting(visiting, copy.ServerConnectionElsewhereTitle)).toBeVisible();
  await visiting.evaluate(() => localStorage.removeItem('study.locale'));
  await visiting.reload();
  await expect(waiting(visiting, italian.ServerConnectionElsewhereTitle)).toBeVisible();

  // Taking the library over, the Italian browser keeps the English chosen there.
  await holder.close();
  await expectSubject(visiting, 'English library', expect);

  // An English browser whose library saves Italian waits in Italian in a second tab.
  await page.goto(url);
  await onboard(page, 'Italian library');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: copy.Settings, exact: true }).click();
  const settings = page.getByRole('dialog', { name: copy.Settings });

  await settings
    .getByRole('navigation')
    .getByRole('button', { name: copy.GeneralSettingsTitle, exact: true })
    .click();
  await settings.getByRole('combobox', { name: copy.GeneralSettingsLanguage }).click();
  await page.getByRole('option', { name: copy.ItalianOwnName, exact: true }).click();
  await page
    .getByRole('dialog', { name: italian.Settings })
    .getByRole('button', { name: italian.Close })
    .click();

  const second = await context.newPage();

  await second.goto(url);
  await expect(waiting(second, italian.ServerConnectionElsewhereTitle)).toBeVisible();
});

test("an Italian browser runs a new library's first run in Italian and the library keeps it", async ({
  browser,
  resources,
  workerBuild,
  expect
}) => {
  const url = await serveWorkerClient(workerBuild, resources);
  const italian = catalogs.italian;

  await using visitor = await browser.newContext({ locale: 'it-IT' });
  const page = await visitor.newPage();

  await page.goto(url);
  await onboard(page, 'Biologia', italian);
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // The library saved Italian, so a device that remembers English still opens it in Italian.
  await page.evaluate(() => localStorage.setItem('study.locale', 'english'));
  await page.reload();
  await expectSubject(page, 'Biologia', expect, italian);
});

test('the worker build runs when this browser denies or fills its local storage', async ({
  browser,
  page,
  resources,
  workerBuild,
  expect
}) => {
  const url = await serveWorkerClient(workerBuild, resources);
  const italian = catalogs.italian;

  // Storage denied outright: the first run still opens, in the browser's language.
  await using denied = await browser.newContext({ locale: 'it-IT' });
  const visitor = await denied.newPage();

  await denied.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get: () => {
        throw new DOMException('The operation is insecure.', 'SecurityError');
      }
    });
  });
  await visitor.goto(url);
  await onboard(visitor, 'Denied storage', italian);
  await expect(visitor.getByRole('dialog')).toHaveCount(0);

  // With nothing remembered here, a second tab waits in the browser's language too.
  const waiting = await denied.newPage();

  await waiting.goto(url);
  await expect(
    waiting.getByRole('alert').filter({
      has: waiting.getByRole('heading', {
        name: italian.ServerConnectionElsewhereTitle,
        exact: true
      })
    })
  ).toBeVisible();

  // Storage full: remembering the saved language fails, and the library still opens.
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    };
  });
  await page.goto(url);
  await onboard(page, 'Full storage');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expectSubject(page, 'Full storage', expect);
});

test('server code hashes inside the server worker as it does on Bun', async ({
  page,
  resources,
  workerBuild,
  expect
}) => {
  const url = await serveWorkerClient(workerBuild, resources);
  // Several updates, mixing text and bytes, spanning more than one 64-byte block.
  const parts = ['Worker ', 'sentinel ✓ '.repeat(8)];
  const hasher = () =>
    new Bun.CryptoHasher('sha256').update(parts[0]!).update(new TextEncoder().encode(parts[1]));

  const server = page.waitForEvent('worker', (worker) => worker.url().endsWith('/worker.js'));

  await page.goto(url);
  await page.getByRole('dialog', { name: copy.OnboardingWelcomeTitle, exact: true }).waitFor();

  const digests = await (
    await server
  ).evaluate((parts) => {
    const hash = () =>
      new Bun.CryptoHasher('sha256').update(parts[0]!).update(new TextEncoder().encode(parts[1]));

    return {
      hex: hash().digest('hex'),
      base64url: hash().digest('base64url'),
      bytes: Array.from(hash().digest())
    };
  }, parts);

  expect(digests).toEqual({
    hex: hasher().digest('hex'),
    base64url: hasher().digest('base64url'),
    bytes: Array.from(hasher().digest())
  });
});
