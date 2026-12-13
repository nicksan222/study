import { catalogs } from '@study/localization';
import { spawnScopedProcess, temporaryDirectory, testPolicy } from '@study/server/testing/support';
import type { Page } from 'playwright';
import { createServer, preview } from 'vite-plus';

import { materialFormats } from '../fixtures/material-formats.ts';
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

test('the worker keeps local data when Turso is unreachable and disconnects after reopening', async ({
  page,
  context,
  resources,
  workerBuild,
  expect
}) => {
  const url = await serveWorkerClient(workerBuild, resources);
  const remote = 'worker-test.turso.io';
  const scoped = crypto.randomUUID();
  const platform = crypto.randomUUID();
  const auth: string[] = [];

  await context.route('https://api.turso.tech/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;

    expect(request.headers().authorization).toBe('Bearer ' + platform);

    if (path.endsWith('/organizations')) return route.fulfill({ json: [{ slug: 'worker' }] });

    if (path.endsWith('/tokens')) return route.fulfill({ json: { jwt: scoped } });

    if (request.method() === 'GET') return route.fulfill({ status: 404 });

    const { name } = request.postDataJSON();

    return route.fulfill({ json: { database: { Name: name, Hostname: remote } } });
  });
  await context.route('https://' + remote + '/**', async (route) => {
    auth.push(route.request().headers().authorization ?? '');
    await route.abort();
  });
  await page.goto(url);
  const username = await page
    .getByRole('textbox', { name: copy.OnboardingUsername, exact: true })
    .inputValue();

  await onboard(page, 'Local library');
  const dialog = page.getByRole('dialog', { name: copy.Settings });
  const token = dialog
    .locator('input[type=password]')
    .and(dialog.getByLabel(copy.TursoPlatformKey));
  const data = async () => {
    await page.getByRole('button', { name: copy.Settings, exact: true }).click();
    await dialog
      .getByRole('navigation')
      .getByRole('button', { name: copy.DataSettingsTitle, exact: true })
      .click();
  };

  await data();
  await expect(dialog).toContainText('study-' + username);
  await token.fill(platform);
  await dialog.getByRole('button', { name: copy.TursoConnect, exact: true }).click();
  await expect(dialog).toContainText(copy.TursoRetrying);
  const resumed = context.waitForEvent(
    'request',
    (request) => new URL(request.url()).hostname === remote
  );

  await page.reload();
  await resumed;
  expect([...new Set(auth)]).toEqual(['Bearer ' + scoped]);
  await expectSubject(page, 'Local library', expect);
  await data();
  await expect(dialog).toContainText(remote);
  await dialog.getByRole('button', { name: copy.TursoDisconnect, exact: true }).click();
  await expect(token).toHaveValue('');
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
  workerBuild,
  expect
}) => {
  const url = await serveWorkerClient(workerBuild, resources);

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
  await page.waitForFunction(() => !navigator.onLine);

  // The query manager receives the offline event before this local mutation.
  const sidebar = page.getByRole('complementary', { name: copy.SidebarNavigation });

  await sidebar.getByRole('button', { name: copy.NewProject }).click();
  const create = page.getByRole('dialog', { name: copy.NewProject });

  await create.getByRole('textbox', { name: copy.ProjectName }).fill('Created offline');
  await create.getByRole('button', { name: copy.CreateProject, exact: true }).click();
  await expect(create).toHaveCount(0);
  await expect(sidebar.getByRole('combobox', { name: 'Created offline' })).toBeVisible();
  await page.goto(url);
  await expectSubject(page, 'Created offline', expect);
  await expectSubject(page, 'Offline sentinel', expect);
  await expect(page.getByRole('dialog', { name: copy.OnboardingWelcomeTitle })).toHaveCount(0);
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);

  const fonts = await readFontCache(page);

  expect(fonts.families).toContain('KaTeX_Main');
  expect(fonts.failed).toEqual([]);
  expect(fonts.uncached).toEqual([]);
  expect(fonts.cachedFallbacks).toEqual([]);
});

test('installing a second service worker scope preserves the first offline shell', async ({
  context,
  page,
  expect
}) => {
  const entrypoint = Bun.fileURLToPath(new URL('../../../src/service-worker.ts', import.meta.url));
  const scopes = ['stable', 'preview'];
  const workers = new Map<string, Bun.BuildArtifact>(
    await Promise.all(
      scopes.map(async (version) => {
        const { outputs } = await Bun.build({
          entrypoints: [entrypoint],
          target: 'browser',
          define: { STUDY_SHELL: JSON.stringify({ version, files: ['./'] }) }
        });

        return [`/${version}/sw.js`, outputs[0]!] as const;
      })
    )
  );
  await using web = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch(request) {
      const { pathname } = new URL(request.url);
      const worker = workers.get(pathname);

      if (worker) return new Response(worker);

      return new Response(pathname, { headers: { 'content-type': 'text/html' } });
    }
  });

  for (const scope of scopes) {
    await page.goto(new URL(`${scope}/`, web.url).href);
    await page.evaluate(async () => {
      await navigator.serviceWorker.register('sw.js');

      if (!navigator.serviceWorker.controller)
        await new Promise<void>((resolve) => {
          navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), {
            once: true
          });
        });
    });
  }

  await context.setOffline(true);
  await page.goto(new URL('stable/', web.url).href);
  await expect(page.locator('body')).toHaveText('/stable/');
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

test('the worker build keeps HTML, Office and spreadsheet uploads it cannot read', async ({
  page,
  resources,
  workerBuild,
  expect
}) => {
  const url = await serveWorkerClient(workerBuild, resources);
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
