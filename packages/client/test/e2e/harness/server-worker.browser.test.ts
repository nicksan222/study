import { catalogs } from '@study/localization';
import {
  createFakeTurso,
  readDatabaseImage,
  spawnScopedProcess,
  testPolicy
} from '@study/server/testing/support';
import type { Page, Worker } from 'playwright';
import { createServer, preview } from 'vite-plus';

import { materialFormats } from '../fixtures/material-formats.ts';
import { test } from './index.ts';
import type { BrowserFixtures } from './index.ts';

const copy = catalogs.english;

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

  return `http://127.0.0.1:${address.port}/notes`;
}

/** Serves the client from the Vite dev server in worker mode, without a Study HTTP server. */
async function serveWorkerDevClient(resources: BrowserFixtures['resources']): Promise<string> {
  // Playwright workers here run with NODE_ENV=production, which a dev server would also apply to
  // its dependencies; `vp dev` resolves its development default when NODE_ENV is unset.
  const nodeEnv = process.env.NODE_ENV;

  resources.defer(() => {
    if (nodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = nodeEnv;
  });
  delete process.env.NODE_ENV;
  const web = resources.manage(
    await createServer({
      configFile,
      mode: 'worker',
      server: { host: '127.0.0.1', port: 0, strictPort: false }
    })
  );

  await web.listen();
  const address = web.httpServer?.address();

  if (!address || typeof address === 'string') throw new Error('Vite did not open a TCP port');

  return `http://127.0.0.1:${address.port}/notes`;
}

/** Keeps the library on this device at the first-run storage step, shown in `words`. */
async function chooseThisDevice(page: Page, words: Words = copy): Promise<void> {
  const step = page.getByRole('dialog', { name: words.StorageChoiceTitle, exact: true });

  await step.getByRole('radio', { name: words.StorageLocal, exact: true }).click();
  await step.getByRole('button', { name: words.OnboardingNext, exact: true }).click();
}

/**
 * Chooses where the library lives (this device by default), then completes onboarding with one
 * subject, reading its steps in `words`.
 */
async function onboard(
  page: Page,
  subject: string,
  choose: (page: Page, words: Words) => Promise<void> = chooseThisDevice,
  words: Words = copy
): Promise<void> {
  await choose(page, words);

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

/**
 * Loads every font face the page's stylesheets declare and compares the files they name with the
 * service worker's cache. A face loads its first source, so the later ones are fallbacks.
 */
async function readFontCache(page: Page) {
  return page.evaluate(async () => {
    const faces = [...document.fonts];
    const failed = await Promise.all(
      faces.map((face) =>
        face.load().then(
          () => '',
          () => face.family
        )
      )
    );
    const sources: string[][] = [];

    for (const sheet of document.styleSheets)
      for (const rule of sheet.cssRules)
        if (rule instanceof CSSFontFaceRule)
          sources.push(
            [...rule.style.getPropertyValue('src').matchAll(/url\("?([^")]+)"?\)/g)].map(
              ([, url = '']) => new URL(url, sheet.href ?? location.href).href
            )
          );

    const cached = new Set<string>();

    for (const name of await caches.keys())
      for (const request of await (await caches.open(name)).keys()) cached.add(request.url);

    return {
      families: faces.map((face) => face.family),
      failed: failed.filter(Boolean),
      // An inlined source needs no file.
      uncached: sources.flatMap(([first = '']) =>
        first.startsWith('data:') || cached.has(first) ? [] : [first]
      ),
      cachedFallbacks: sources.flatMap(([, ...fallbacks]) =>
        fallbacks.filter((url) => cached.has(url))
      )
    };
  });
}

test('the web client runs on the server worker and keeps its data across a reload', async ({
  page,
  resources,
  expect
}, info) => {
  const url = await serveWorkerClient(info.outputPath('worker-client'), resources);

  // No Study HTTP server runs, so any call that left the browser would reach this origin.
  const httpCalls: string[] = [];

  page.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/rpc')) httpCalls.push(request.url());
  });
  await page.goto(url);
  const storage = page.getByRole('dialog', { name: copy.StorageChoiceTitle, exact: true });

  await expect(storage.getByRole('radio', { name: copy.StorageTurso })).toBeEnabled();
  await onboard(page, 'Worker sentinel');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // A reload ends the worker; the next one reopens the database in the origin private file system.
  await page.reload();
  await expectSubject(page, 'Worker sentinel', expect);
  await expect(page.getByRole('dialog', { name: copy.OnboardingWelcomeTitle })).toHaveCount(0);
  await expect(storage).toHaveCount(0);
  expect(httpCalls).toEqual([]);
});

test('the dev server runs the client on the server worker', async ({ page, resources, expect }) => {
  const url = await serveWorkerDevClient(resources);
  const httpCalls: string[] = [];

  page.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/rpc')) httpCalls.push(request.url());
  });
  await page.goto(url);
  await onboard(page, 'Dev worker sentinel');
  await expectSubject(page, 'Dev worker sentinel', expect);
  expect(httpCalls).toEqual([]);
});

test('the worker build installs and boots isolated from its cache with the network off', async ({
  context,
  page,
  resources,
  expect
}, info) => {
  const url = await serveWorkerClient(info.outputPath('worker-client'), resources);

  await page.goto(url);
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', /manifest/);
  const manifest = await page.evaluate(async () => {
    const link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]')!;
    const parsed = await (await fetch(link.href)).json();
    const icons = await Promise.all(
      parsed.icons.map(async ({ src }: { src: string }) => {
        const response = await fetch(new URL(src, link.href));

        return response.ok && response.headers.get('content-type');
      })
    );

    return { ...parsed, icons };
  });

  expect(manifest).toMatchObject({
    name: 'Study',
    short_name: 'Study',
    start_url: expect.any(String),
    scope: expect.any(String),
    display: 'standalone',
    theme_color: expect.stringMatching(/^#/),
    background_color: expect.stringMatching(/^#/)
  });
  expect(manifest.icons).toContain('image/png');
  expect(manifest.icons).not.toContain(false);

  await onboard(page, 'Offline sentinel');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // The service worker controls the page once it has installed, which precaches the shell.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        if (navigator.serviceWorker.controller) resolve();
        else navigator.serviceWorker.addEventListener('controllerchange', () => resolve());
      })
  );

  await context.setOffline(true);
  await page.reload();
  await expectSubject(page, 'Offline sentinel', expect);
  await expect(page.getByRole('dialog', { name: copy.OnboardingWelcomeTitle })).toHaveCount(0);
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);

  const fonts = await readFontCache(page);

  expect(fonts.families).toContain('KaTeX_Main');
  expect(fonts.failed).toEqual([]);
  expect(fonts.uncached).toEqual([]);
  expect(fonts.cachedFallbacks).toEqual([]);
});

test('a second tab waits while another tab holds the database, then takes it over', async ({
  context,
  page,
  resources,
  expect
}, info) => {
  const url = await serveWorkerClient(info.outputPath('worker-client'), resources);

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
  expect
}, info) => {
  const url = await serveWorkerClient(info.outputPath('worker-client'), resources);
  const italian = catalogs.italian;
  const waiting = (tab: Page, title: string) =>
    tab.getByRole('alert').filter({ has: tab.getByRole('heading', { name: title, exact: true }) });

  // An Italian browser waits in the English its library saved, and in Italian before any is saved.
  await using visitor = await browser.newContext({ locale: 'it-IT' });
  const holder = await visitor.newPage();
  const visiting = await visitor.newPage();

  await holder.goto(url);
  await chooseThisDevice(holder, italian);
  await holder
    .getByRole('dialog', { name: italian.OnboardingWelcomeTitle, exact: true })
    .getByRole('combobox', { name: italian.GeneralSettingsLanguage })
    .click();
  await holder.getByRole('option', { name: copy.EnglishOwnName, exact: true }).click();
  await onboard(holder, 'English library', () => Promise.resolve());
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
  expect
}, info) => {
  const url = await serveWorkerClient(info.outputPath('worker-client'), resources);
  const italian = catalogs.italian;

  await using visitor = await browser.newContext({ locale: 'it-IT' });
  const page = await visitor.newPage();

  await page.goto(url);
  await expect(
    page.getByRole('dialog', { name: italian.StorageChoiceTitle, exact: true })
  ).toBeVisible();
  await onboard(page, 'Biologia', chooseThisDevice, italian);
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
  expect
}, info) => {
  const url = await serveWorkerClient(info.outputPath('worker-client'), resources);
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
  await expect(
    visitor.getByRole('dialog', { name: italian.StorageChoiceTitle, exact: true })
  ).toBeVisible();
  await onboard(visitor, 'Denied storage', chooseThisDevice, italian);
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

/** Opens Settings › Data in the settings dialog. */
async function openDataSettings(page: Page) {
  await page.getByRole('button', { name: copy.Settings, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: copy.Settings });

  await dialog
    .getByRole('navigation')
    .getByRole('button', { name: copy.DataSettingsTitle, exact: true })
    .click();

  return dialog;
}

test('the worker build exports the library as a SQLite file holding its data', async ({
  page,
  resources,
  expect
}, info) => {
  const url = await serveWorkerClient(info.outputPath('worker-client'), resources);

  await page.goto(url);
  await onboard(page, 'Exported sentinel');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const dialog = await openDataSettings(page);

  await expect(dialog.getByText(copy.DataBackupsUnavailable, { exact: true })).toBeVisible();
  await expect(dialog.getByRole('group', { name: copy.StorageModeTitle })).toContainText(
    copy.StorageLocal
  );
  const downloadEvent = page.waitForEvent('download');

  await dialog.getByRole('button', { name: copy.DataExportLibrary, exact: true }).click();
  const download = await downloadEvent;
  const saved = info.outputPath('study-library.sqlite');

  await download.saveAs(saved);
  const bytes = await Bun.file(saved).bytes();

  expect(download.suggestedFilename()).toMatch(/^study-library-\d{4}-\d{2}-\d{2}\.sqlite$/);
  expect(new TextDecoder().decode(bytes.subarray(0, 16))).toBe('SQLite format 3\0');
  // Rollback-journal format: the file opens on its own, with no write-ahead log beside it.
  expect([bytes[18], bytes[19]]).toEqual([1, 1]);

  const library = await readDatabaseImage(bytes);

  expect(library.integrity).toEqual(['ok']);
  expect(library.projects).toContain('Exported sentinel');
});

/** A Turso endpoint on another origin that stores uploads and answers the CORS preflight. */
async function serveFakeTurso(resources: BrowserFixtures['resources'], token: string) {
  const turso = await createFakeTurso(token);
  const fake = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: (request) => turso.handle(request)
  });

  resources.defer(() => {
    void fake.stop(true);
    turso.close();
  });

  return Object.assign(turso, { origin: fake.url.origin });
}

test('the worker build connects a Turso database from its cross-origin isolated page', async ({
  page,
  resources,
  expect
}, info) => {
  const url = await serveWorkerClient(info.outputPath('worker-client'), resources);
  const turso = await serveFakeTurso(resources, 'fixture-turso-token');

  await page.goto(url);
  const step = page.getByRole('dialog', { name: copy.StorageChoiceTitle, exact: true });

  await step.getByRole('radio', { name: copy.StorageTurso, exact: true }).click();
  await step.getByRole('textbox', { name: copy.StorageTursoUrl }).fill(turso.origin);
  const token = step.getByLabel(copy.StorageTursoToken);

  await token.fill('wrong-token');
  await token.press('Enter');
  await expect(step.getByRole('alert')).toHaveText(copy.StorageTursoRejected);
  await token.fill('fixture-turso-token');
  await step.getByRole('button', { name: copy.OnboardingNext, exact: true }).click();
  await page
    .getByRole('dialog', { name: copy.OnboardingWelcomeTitle, exact: true })
    .getByRole('button', { name: copy.OnboardingSkip, exact: true })
    .click();
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);
  expect(turso.pipelines).toBe(1);
  const location = (await openDataSettings(page)).getByRole('group', {
    name: copy.StorageModeTitle
  });

  await expect(location).toContainText(`${copy.StorageTurso} · ${new URL(turso.origin).host}`);
  await expect(location).toContainText(copy.StorageTursoSyncHelp);
  await page
    .getByRole('group', { name: copy.StorageTursoUploadTitle, exact: true })
    .getByRole('button', { name: copy.StorageTursoUploadNow, exact: true })
    .click();
  await expect(
    page.getByText(new RegExp(copy.StorageTursoUploaded.replace('{time}', '.+')))
  ).toBeVisible();
  const { image, sha256, chunks, storedChunks } = turso.snapshot() ?? {};
  const bytes = image ?? new Uint8Array();

  expect(storedChunks).toBe(Number(chunks));
  expect(sha256).toBe(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)).toHex());
  expect(new TextDecoder().decode(bytes)).not.toContain('fixture-turso-token');
  const library = await readDatabaseImage(bytes);

  expect(library.integrity).toEqual(['ok']);
});

/** Connects the fake Turso database at the first-run storage step. */
function connectTurso(origin: string) {
  return async (page: Page) => {
    const step = page.getByRole('dialog', { name: copy.StorageChoiceTitle, exact: true });

    await step.getByRole('radio', { name: copy.StorageTurso, exact: true }).click();
    await step.getByRole('textbox', { name: copy.StorageTursoUrl }).fill(origin);
    await step.getByLabel(copy.StorageTursoToken).fill('fixture-turso-token');
    await step.getByRole('button', { name: copy.OnboardingNext, exact: true }).click();
  };
}

/** Uploads from Settings › Data and waits for the new snapshot to become current. */
async function uploadNow(
  page: Page,
  turso: Awaited<ReturnType<typeof serveFakeTurso>>,
  expect: BrowserFixtures['expect']
) {
  const before = turso.snapshot()?.revision;

  await page
    .getByRole('group', { name: copy.StorageTursoUploadTitle, exact: true })
    .getByRole('button', { name: copy.StorageTursoUploadNow, exact: true })
    .click();
  await expect.poll(() => turso.snapshot()?.revision).not.toBe(before);
  await expect(page.getByText(copy.StorageTursoUploadFailed)).toHaveCount(0);
}

/** Declines the library the connected database already holds, as today's empty start. */
async function startEmpty(page: Page) {
  await page
    .getByRole('dialog', { name: copy.StorageTursoLibraryFoundTitle, exact: true })
    .getByRole('button', { name: copy.StorageTursoLibraryStartEmpty, exact: true })
    .click();
}

test('a second browser uses the library its database already holds from the first run', async ({
  browser,
  page,
  resources,
  expect
}, info) => {
  const url = await serveWorkerClient(info.outputPath('worker-client'), resources);
  const turso = await serveFakeTurso(resources, 'fixture-turso-token');

  await page.goto(url);
  await onboard(page, 'Uploaded subject', connectTurso(turso.origin));
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await openDataSettings(page);
  await uploadNow(page, turso, expect);
  const uploaded = turso.snapshot()?.revision;

  await using other = await browser.newContext();
  const second = await other.newPage();

  await second.goto(url);
  await connectTurso(turso.origin)(second);
  const offer = second.getByRole('dialog', {
    name: copy.StorageTursoLibraryFoundTitle,
    exact: true
  });

  await expect(offer).toContainText(copy.StorageTursoLibraryFoundDescription);
  const reloaded = second.waitForEvent('load');

  await offer.getByRole('button', { name: copy.StorageTursoLibraryUse, exact: true }).click();
  await reloaded;
  // The downloaded library already finished onboarding, so it opens straight on its subjects.
  await expectSubject(second, 'Uploaded subject', expect);
  await expect(second.getByRole('dialog')).toHaveCount(0);
  expect(turso.snapshot()?.revision).toBe(uploaded);
  const location = (await openDataSettings(second)).getByRole('group', {
    name: copy.StorageModeTitle
  });

  await expect(location).toContainText(`${copy.StorageTurso} · ${new URL(turso.origin).host}`);
});

/** Opens the confirmation for replacing this library with the database's upload. */
async function openDownload(page: Page) {
  await page
    .getByRole('group', { name: copy.StorageTursoDownloadTitle, exact: true })
    .getByRole('button', { name: copy.StorageTursoDownloadNow, exact: true })
    .click();

  return page.getByRole('alertdialog', { name: copy.DataImportLibraryTitle });
}

test('a second browser downloads the uploaded library and stays connected', async ({
  browser,
  page,
  resources,
  expect
}, info) => {
  const url = await serveWorkerClient(info.outputPath('worker-client'), resources);
  const turso = await serveFakeTurso(resources, 'fixture-turso-token');

  await page.goto(url);
  await onboard(page, 'Uploaded subject', connectTurso(turso.origin));
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await openDataSettings(page);
  await uploadNow(page, turso, expect);
  const uploaded = turso.snapshot()?.revision;
  // Everything here is uploaded, so the confirmation carries no warning about lost changes.
  const current = await openDownload(page);

  await expect(current).toHaveAccessibleDescription(copy.StorageTursoDownloadWarning);
  await current.getByRole('button', { name: copy.Cancel, exact: true }).click();
  await expect(current).toHaveCount(0);

  // A separate context has its own origin storage, like another device.
  await using other = await browser.newContext();
  const second = await other.newPage();

  await second.goto(url);
  await connectTurso(turso.origin)(second);
  await startEmpty(second);
  await second
    .getByRole('dialog', { name: copy.OnboardingWelcomeTitle, exact: true })
    .getByRole('button', { name: copy.OnboardingSkip, exact: true })
    .click();
  await openDataSettings(second);
  // Finishing onboarding here is a change the database does not hold yet.
  let confirm = await openDownload(second);

  await expect(confirm).toHaveAccessibleDescription(copy.StorageTursoDownloadUnsentWarning);
  await confirm.getByRole('button', { name: copy.Cancel, exact: true }).click();
  await expect(confirm).toHaveCount(0);
  confirm = await openDownload(second);
  const reloaded = second.waitForEvent('load');

  await confirm.getByRole('textbox').fill(copy.DataImportLibraryConfirmationWord);
  await confirm.getByRole('button', { name: copy.StorageTursoDownloadNow, exact: true }).click();
  await reloaded;
  await expectSubject(second, 'Uploaded subject', expect);
  expect(turso.snapshot()?.revision).toBe(uploaded);

  const location = (await openDataSettings(second)).getByRole('group', {
    name: copy.StorageModeTitle
  });

  await expect(location).toContainText(`${copy.StorageTurso} · ${new URL(turso.origin).host}`);
  await expect(
    second.getByText(new RegExp(copy.StorageTursoUploaded.replace('{time}', '.+')))
  ).toBeVisible();
  await uploadNow(second, turso, expect);
});

test('a second browser confirms before its upload replaces one it has not downloaded', async ({
  browser,
  page,
  resources,
  expect
}, info) => {
  const url = await serveWorkerClient(info.outputPath('worker-client'), resources);
  const turso = await serveFakeTurso(resources, 'fixture-turso-token');

  await page.goto(url);
  await onboard(page, 'Uploaded subject', connectTurso(turso.origin));
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await openDataSettings(page);
  await uploadNow(page, turso, expect);
  const uploaded = turso.snapshot()?.revision;

  await using other = await browser.newContext();
  const second = await other.newPage();

  await second.goto(url);
  await connectTurso(turso.origin)(second);
  await startEmpty(second);
  await second
    .getByRole('dialog', { name: copy.OnboardingWelcomeTitle, exact: true })
    .getByRole('button', { name: copy.OnboardingSkip, exact: true })
    .click();
  await openDataSettings(second);
  const button = second
    .getByRole('group', { name: copy.StorageTursoUploadTitle, exact: true })
    .getByRole('button', { name: copy.StorageTursoUploadNow, exact: true });
  const conflict = second.getByRole('dialog', { name: copy.StorageTursoConflictTitle });

  await button.click();
  await expect(conflict).toContainText(copy.StorageTursoConflictWarning);
  await conflict.getByRole('button', { name: copy.Cancel, exact: true }).click();
  await expect(conflict).toHaveCount(0);
  await expect(button).toBeFocused();
  await expect(second.getByText(copy.StorageTursoUploadFailed)).toHaveCount(0);
  expect(turso.snapshot()?.revision).toBe(uploaded);

  await second.keyboard.press('Enter');
  await expect(conflict).toBeVisible();
  await conflict
    .getByRole('button', { name: copy.StorageTursoConflictReplace, exact: true })
    .focus();
  await second.keyboard.press('Enter');
  await expect.poll(() => turso.snapshot()?.revision).not.toBe(uploaded);
  await expect(conflict).toHaveCount(0);
  await expect(
    second.getByText(new RegExp(copy.StorageTursoUploaded.replace('{time}', '.+')))
  ).toBeVisible();
});

/**
 * Holds the server worker's quiet-period timers (30 s) until `elapse` runs them, so a journey
 * can pass the delay without waiting for it. Other timers keep running.
 */
function holdQuietTimers(page: Page) {
  const workers = new Set<Worker>();

  page.on('worker', (worker) => {
    worker.on('close', () => workers.delete(worker));
    worker
      .evaluate(() => {
        const held = new Map<number, () => void>();
        const { setTimeout: start, clearTimeout: stop } = globalThis;
        let next = -1;

        Object.assign(globalThis, {
          setTimeout: (task: () => void, delay?: number, ...rest: unknown[]) => {
            if (delay !== 30_000) return start(task, delay, ...rest);

            held.set(next, task);

            return next--;
          },
          clearTimeout: (id?: number) => (held.delete(id ?? 0) ? undefined : stop(id)),
          elapseQuietTimers: () => {
            const due = [...held.values()];

            held.clear();

            for (const task of due) task();

            return due.length;
          }
        });
      })
      .then(
        () => workers.add(worker),
        () => undefined // A worker that ended before it was patched holds no timers.
      );
  });

  return {
    /** Runs the held timers of every live worker and returns how many ran. */
    elapse: async () => {
      let ran = 0;

      for (const worker of workers)
        ran += await worker.evaluate(() =>
          (globalThis as unknown as { elapseQuietTimers: () => number }).elapseQuietTimers()
        );

      return ran;
    }
  };
}

test('the worker build uploads changes to Turso on its own once they settle', async ({
  page,
  resources,
  expect
}, info) => {
  const url = await serveWorkerClient(info.outputPath('worker-client'), resources);
  const turso = await serveFakeTurso(resources, 'fixture-turso-token');
  const quiet = holdQuietTimers(page);

  await page.goto(url);
  await onboard(page, 'Automatic subject', connectTurso(turso.origin));
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await openDataSettings(page);
  await expect(page.getByRole('status').getByText(copy.StorageTursoSyncPending)).toBeVisible();
  expect(turso.snapshot()).toBeUndefined();

  expect(await quiet.elapse()).toBe(1);
  await expect.poll(() => turso.snapshot()?.revision).toBeDefined();
  await expect(
    page.getByText(new RegExp(copy.StorageTursoUploaded.replace('{time}', '.+')))
  ).toBeVisible();
  const library = await readDatabaseImage(turso.snapshot()?.image ?? new Uint8Array());

  expect(library.projects).toContain('Automatic subject');
});

test('the worker build stops syncing with Turso, then connects again from Data settings', async ({
  page,
  resources,
  expect
}, info) => {
  const url = await serveWorkerClient(info.outputPath('worker-client'), resources);
  const turso = await serveFakeTurso(resources, 'fixture-turso-token');

  // Held quiet periods keep automatic uploads out of this journey's manual ones.
  holdQuietTimers(page);
  await page.goto(url);
  await onboard(page, 'Synced subject', connectTurso(turso.origin));
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await openDataSettings(page);
  await uploadNow(page, turso, expect);
  const uploaded = turso.snapshot()?.revision;

  await page
    .getByRole('group', { name: copy.StorageTursoStop, exact: true })
    .getByRole('button', { name: copy.StorageTursoStop, exact: true })
    .click();
  const confirm = page.getByRole('dialog', { name: copy.StorageTursoStopConfirmTitle });

  await expect(confirm).toContainText(copy.StorageTursoStopWarning);
  await confirm.getByRole('button', { name: copy.StorageTursoStop, exact: true }).click();
  await expect(confirm).toHaveCount(0);
  await page.reload();
  await expectSubject(page, 'Synced subject', expect);
  const location = (await openDataSettings(page)).getByRole('group', {
    name: copy.StorageModeTitle
  });

  await expect(location).toContainText(copy.StorageLocal);
  await expect(page.getByRole('group', { name: copy.StorageTursoUploadTitle })).toHaveCount(0);
  expect(turso.snapshot()?.revision).toBe(uploaded);

  await page
    .getByRole('group', { name: copy.StorageTurso, exact: true })
    .getByRole('button', { name: copy.StorageTursoConnect, exact: true })
    .click();
  const form = page.getByRole('dialog', { name: copy.StorageTurso, exact: true });
  const token = form.getByLabel(copy.StorageTursoToken);

  await form.getByRole('textbox', { name: copy.StorageTursoUrl }).fill(turso.origin);
  await token.fill('wrong-token');
  await form.getByRole('button', { name: copy.Save, exact: true }).click();
  await expect(form.getByRole('alert')).toContainText(copy.StorageTursoRejected);
  await token.fill('fixture-turso-token');
  await token.press('Enter');
  await expect(form).toHaveCount(0);
  await expect(location).toContainText(`${copy.StorageTurso} · ${new URL(turso.origin).host}`);

  // Stopping forgot the last upload, so the database's copy reads as unseen.
  await page
    .getByRole('group', { name: copy.StorageTursoUploadTitle, exact: true })
    .getByRole('button', { name: copy.StorageTursoUploadNow, exact: true })
    .click();
  await page
    .getByRole('dialog', { name: copy.StorageTursoConflictTitle })
    .getByRole('button', { name: copy.StorageTursoConflictReplace, exact: true })
    .click();
  await expect.poll(() => turso.snapshot()?.revision).not.toBe(uploaded);
  await expect(
    page.getByText(new RegExp(copy.StorageTursoUploaded.replace('{time}', '.+')))
  ).toBeVisible();
});

/** Expects `kept` among the subjects and `replaced` gone. */
async function expectOnlySubject(
  page: Page,
  kept: string,
  replaced: string,
  expect: BrowserFixtures['expect']
) {
  await page.getByRole('combobox', { name: copy.ChooseProject }).click();
  await expect(page.getByRole('option', { name: kept, exact: true })).toBeVisible();
  await expect(page.getByRole('option', { name: replaced, exact: true })).toHaveCount(0);
  await page.keyboard.press('Escape');
}

test('the worker build replaces its library with an exported one, across a reload', async ({
  page,
  resources,
  expect
}, info) => {
  const url = await serveWorkerClient(info.outputPath('worker-client'), resources);

  await page.goto(url);
  await onboard(page, 'Library A');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const downloadEvent = page.waitForEvent('download');

  await (
    await openDataSettings(page)
  )
    .getByRole('button', { name: copy.DataExportLibrary, exact: true })
    .click();
  const saved = info.outputPath('library-a.sqlite');

  await (await downloadEvent).saveAs(saved);
  await page.keyboard.press('Escape');
  await page
    .getByRole('complementary', { name: copy.SidebarNavigation })
    .getByRole('button', { name: copy.NewProject, exact: true })
    .click();
  const create = page.getByRole('dialog', { name: copy.NewProject, exact: true });

  await create.getByRole('textbox', { name: copy.ProjectName, exact: true }).fill('Library B');
  await create.getByRole('button', { name: copy.CreateProject, exact: true }).click();
  await expect(create).toBeHidden();

  await (
    await openDataSettings(page)
  )
    .locator(`input[type="file"][aria-label="${copy.DataImportLibrary}"]`)
    .setInputFiles(saved);
  const confirm = page.getByRole('alertdialog', { name: copy.DataImportLibraryTitle });
  const reloaded = page.waitForEvent('load');

  await confirm.getByRole('textbox').fill(copy.DataImportLibraryConfirmationWord);
  await confirm.getByRole('button', { name: copy.DataImportLibrary, exact: true }).click();
  await reloaded;
  await expectOnlySubject(page, 'Library A', 'Library B', expect);

  await page.reload();
  await expectOnlySubject(page, 'Library A', 'Library B', expect);
});

/**
 * Lets `recordOtherBaseline` end this page's server worker, which the page keeps private.
 * Call before the first navigation.
 */
async function trackServerWorkers(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const Base = globalThis.Worker;
    const workers: InstanceType<typeof Base>[] = [];

    Object.assign(globalThis, {
      studyWorkers: workers,
      Worker: class extends Base {
        constructor(...args: ConstructorParameters<typeof Base>) {
          super(...args);
          workers.push(this);
        }
      }
    });
  });
}

/**
 * Ends the page's server worker, then renames the migrator's receipts in the stored library,
 * as a library made by a build with another schema baseline would record them. Edits the bytes
 * of the storage pool's file in place: same-length text keeps every SQLite page valid.
 */
async function recordOtherBaseline(page: Page): Promise<void> {
  await page.evaluate(async () => {
    for (const worker of (
      globalThis as unknown as { studyWorkers: InstanceType<typeof globalThis.Worker>[] }
    ).studyWorkers)
      worker.terminate();

    // The browser releases the worker's lock, and its storage handles, once the worker has ended.
    await navigator.locks.request('study.database', async () => {
      const root = await navigator.storage.getDirectory();
      const pool = await root.getDirectoryHandle('.opfs-sahpool');
      const opaque = await pool.getDirectoryHandle('.opaque');
      let renamed = 0;

      for await (const entry of opaque as unknown as AsyncIterable<[string, FileSystemHandle]>)
        if (entry[1].kind === 'file') {
          const handle = entry[1] as FileSystemFileHandle;
          const bytes = new Uint8Array(await (await handle.getFile()).arrayBuffer());
          // The pool's header names the file in its first bytes; the database follows at 4096.
          const name = new TextDecoder().decode(bytes.subarray(0, 512)).replace(/\0.*$/s, '');

          if (name !== '/study.sqlite') continue;

          const text = Array.from(bytes, (byte) => String.fromCharCode(byte)).join('');

          for (const match of text.slice(4096).matchAll(/\d{14}_[a-z_-]+/g)) {
            bytes[4096 + match.index] = '1'.charCodeAt(0);
            renamed++;
          }

          const writable = await handle.createWritable();

          await writable.write(bytes);
          await writable.close();
        }

      if (!renamed) throw new Error('The stored library records no migration');
    });
  });
}

test('the worker build starts a new library when the stored one has another schema baseline', async ({
  page,
  resources,
  expect
}, info) => {
  const url = await serveWorkerClient(info.outputPath('worker-client'), resources);

  await trackServerWorkers(page);
  await page.goto(url);
  await onboard(page, 'Older library');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await recordOtherBaseline(page);
  await page.reload();
  const outdated = page.getByRole('alert').filter({
    has: page.getByRole('heading', { name: copy.ServerLibraryOutdatedTitle, exact: true })
  });

  await expect(outdated).toBeVisible();
  await expect(page.getByText(copy.ServerConnectionTitle, { exact: true })).toHaveCount(0);

  // Nothing is deleted until the person confirms; a reload shows the same library again.
  await outdated.getByRole('button', { name: copy.ServerLibraryStartNew, exact: true }).click();
  const confirm = page.getByRole('alertdialog', { name: copy.ServerLibraryStartNewTitle });

  await confirm.getByRole('button', { name: copy.Cancel, exact: true }).click();
  await page.reload();
  await expect(outdated).toBeVisible();

  await outdated.getByRole('button', { name: copy.ServerLibraryStartNew, exact: true }).click();
  const reloaded = page.waitForEvent('load');

  await confirm.getByRole('textbox').fill(copy.DeleteConfirmationWord);
  await confirm.getByRole('button', { name: copy.ServerLibraryStartNew, exact: true }).click();
  await reloaded;
  await onboard(page, 'New library');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await page.reload();
  await expectOnlySubject(page, 'New library', 'Older library', expect);
});

test('server code hashes inside the server worker as it does on Bun', async ({
  page,
  resources,
  expect
}, info) => {
  const url = await serveWorkerClient(info.outputPath('worker-client'), resources);
  // Several updates, mixing text and bytes, spanning more than one 64-byte block.
  const parts = ['Worker ', 'sentinel ✓ '.repeat(8)];
  const hasher = () =>
    new Bun.CryptoHasher('sha256').update(parts[0]!).update(new TextEncoder().encode(parts[1]));

  await page.goto(url);
  // A module worker that loads the built server bundle, as the client's worker does, then hashes.
  const digests = await page.evaluate(
    ({ bundle, parts }) => {
      const source = `import ${JSON.stringify(bundle)};
const hasher = () => new Bun.CryptoHasher('sha256')
  .update(${JSON.stringify(parts[0])})
  .update(new TextEncoder().encode(${JSON.stringify(parts[1])}));
self.postMessage({
  hex: hasher().digest('hex'),
  base64url: hasher().digest('base64url'),
  bytes: Array.from(hasher().digest())
});`;
      const worker = new Worker(
        URL.createObjectURL(new Blob([source], { type: 'text/javascript' })),
        {
          type: 'module'
        }
      );

      return new Promise((resolve, reject) => {
        worker.addEventListener('message', (event) => resolve(event.data));
        worker.addEventListener('error', (event) => reject(new Error(event.message)));
      }).finally(() => worker.terminate());
    },
    { bundle: new URL('/worker.js', url).href, parts }
  );

  expect(digests).toEqual({
    hex: hasher().digest('hex'),
    base64url: hasher().digest('base64url'),
    bytes: Array.from(hasher().digest())
  });
});

test('the worker build keeps HTML, Office and spreadsheet uploads it cannot read', async ({
  page,
  resources,
  expect
}, info) => {
  const url = await serveWorkerClient(info.outputPath('worker-client'), resources);
  const files = [
    { name: 'reading.html', mimeType: 'text/html', buffer: Buffer.from('<p>Mitosis</p>') },
    ...(await Promise.all(
      (['docx', 'xlsx'] as const).map(async (format) => {
        const { name, mimeType, path } = materialFormats[format];

        return { name, mimeType, buffer: Buffer.from(await Bun.file(path).arrayBuffer()) };
      })
    ))
  ];

  await page.goto(url);
  await onboard(page, 'Cell biology');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page
    .getByRole('navigation', { name: copy.SidebarNavigation })
    .getByRole('link', { name: copy.UploadedMaterials, exact: true })
    .click();
  await page.getByRole('combobox', { name: copy.UploadedMaterialsAll }).click();
  await page.getByRole('option', { name: 'Cell biology', exact: true }).click();
  await page.locator('input[type="file"]').setInputFiles(files);
  const library = page.getByRole('navigation', { name: copy.UploadedMaterials });
  const panel = page
    .locator('[data-materials-reader]')
    .getByRole('complementary', { name: copy.MaterialSidePanel, exact: true });

  for (const { name } of files) {
    await library.getByRole('link', { name, exact: true }).click();

    const status = panel
      .filter({ hasText: name.split('.').pop()!.toUpperCase() })
      .locator('[data-material-extraction-status]');

    await expect(status).toHaveAttribute('data-material-extraction-status', 'unsupported');
    await expect(status).toHaveText(copy.MaterialExtractionWebUnsupported);
  }
});
