import { catalogs } from '@study/localization';
import { expect, test } from 'playwright/test';
import type { Page } from 'playwright/test';

const copy = catalogs.english;

async function finishSetup(page: Page) {
  const welcome = page.getByRole('dialog', { name: copy.OnboardingWelcomeTitle, exact: true });

  await expect(welcome.getByRole('textbox', { name: copy.OnboardingUsername })).toHaveValue(
    /^[a-z]+-[a-z]+-[a-z0-9]+$/
  );

  for (const name of [
    copy.OnboardingWelcomeTitle,
    copy.GeneralSettingsLanguage,
    copy.ColorScheme,
    copy.OnboardingSubjectsTitle,
    copy.OnboardingNotesTitle,
    copy.OnboardingPagesTitle,
    copy.OnboardingWorkflowTitle
  ]) {
    await page
      .getByRole('dialog', { name, exact: true })
      .getByRole('button', { name: copy.OnboardingNext, exact: true })
      .click();
  }

  const account = page.getByRole('dialog', { name: copy.OnboardingConnectTitle, exact: true });

  await account.getByRole('button', { name: copy.OnboardingFinish, exact: true }).click();
  await expect(account).toBeHidden();
}

/** Headless browsers make no install offer of their own; the person's answer is stubbed too. */
async function offerInstall(page: Page) {
  await page.evaluate(() => {
    const prompt = async () => {
      window.dispatchEvent(new Event('appinstalled'));

      return { outcome: 'accepted' };
    };

    window.dispatchEvent(Object.assign(new Event('beforeinstallprompt'), { prompt }));
  });
}

test('The library lives in the browser and opens again without a network', async ({
  page,
  context
}) => {
  await page.goto('notes');
  await finishSetup(page);

  await page
    .getByRole('textbox', { name: copy.NoteCompose, exact: true })
    .fill('River garden field notebook\n\nThe water level was low this morning.');
  await expect(page).toHaveURL(/\/notes\/\d+$/);
  const editor = page.getByRole('textbox', { name: copy.NotePageEditor, exact: true });

  await expect(editor).toContainText('The water level was low this morning.');
  await expect(page.getByRole('status').filter({ hasText: copy.Saved })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(editor).toContainText('The water level was low this morning.');

  // The service worker is active once it has stored the app, so the next load needs no network.
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.reload();
  await expect(editor).toContainText('The water level was low this morning.');
});

test('An OpenRouter account signs in through the page the provider returns to', async ({
  page,
  context
}) => {
  const exchanges: unknown[] = [];

  // Stands in for the provider: it grants at once, then trades the code for a key.
  await context.route('https://openrouter.ai/**', async (route) => {
    const url = new URL(route.request().url());

    if (url.pathname === '/auth') {
      const callback = new URL(url.searchParams.get('callback_url')!);

      callback.searchParams.set('code', 'granted');

      return route.fulfill({ status: 302, headers: { location: callback.href } });
    }

    if (url.pathname !== '/api/v1/auth/keys') return route.fulfill({ json: { data: [] } });

    exchanges.push(route.request().postDataJSON());

    return route.fulfill({ json: { key: 'granted-key', user_id: 'student' } });
  });

  await page.goto('notes');
  await finishSetup(page);
  // The active service worker answers navigations, and must leave the callback page alone.
  await page.evaluate(async () => void (await navigator.serviceWorker.ready));
  await page.goto('settings');
  await page.getByRole('button', { name: copy.AiSettingsAccount, exact: true }).click();
  await page.getByRole('combobox', { name: copy.AiSettingsProvider, exact: true }).click();
  await page.getByRole('option', { name: copy.AiSettingsOpenRouterAccount, exact: true }).click();

  const opened = context.waitForEvent('page');

  await page.getByRole('button', { name: 'Sign in to OpenRouter', exact: true }).click();
  const signIn = await opened;

  await expect(page.getByRole('button', { name: copy.AiSettingsSignOut })).toBeVisible();
  await expect.poll(() => signIn.isClosed()).toBe(true);
  expect(exchanges).toEqual([expect.objectContaining({ code: 'granted' })]);
});

test('A browser can install the app', async ({ page, request }) => {
  await page.goto('');

  const link = await page.locator('link[rel="manifest"]').getAttribute('href');
  const manifest = await (await request.get(link!)).json();

  expect(manifest).toMatchObject({ name: 'Study', display: 'standalone', scope: '/app/' });

  for (const icon of manifest.icons)
    expect((await request.get(new URL(icon.src, new URL(link!, page.url())).href)).ok()).toBe(true);
});

test('Settings offers to install the app after setup', async ({ page }) => {
  await page.goto('notes');
  await finishSetup(page);
  await page.goto('settings');
  await page.getByRole('button', { name: copy.GeneralSettingsTitle, exact: true }).click();
  await expect(page.getByRole('combobox', { name: copy.GeneralSettingsLanguage })).toBeVisible();
  await offerInstall(page);

  const row = page.getByRole('group', { name: copy.OnboardingInstallTitle, exact: true });

  await row.getByRole('button', { name: copy.InstallAction, exact: true }).click();
  await expect(page.getByRole('group', { name: copy.InstallDoneTitle, exact: true })).toBeVisible();
});

test('Setup offers to install the app and sends ChatGPT to the desktop app', async ({ page }) => {
  await page.goto('notes');
  const next = page.getByRole('button', { name: copy.OnboardingNext, exact: true });

  await expect(page.getByRole('dialog', { name: copy.OnboardingWelcomeTitle })).toBeVisible();
  await offerInstall(page);
  await next.click();
  await page
    .getByRole('dialog', { name: copy.GeneralSettingsLanguage, exact: true })
    .getByRole('button', { name: copy.OnboardingNext, exact: true })
    .click();
  const install = page.getByRole('dialog', { name: copy.OnboardingInstallTitle, exact: true });

  await install.getByRole('button', { name: copy.InstallAction, exact: true }).click();
  await expect(install.getByText(copy.InstallDoneTitle, { exact: true })).toBeVisible();

  for (const name of [
    copy.OnboardingInstallTitle,
    copy.ColorScheme,
    copy.OnboardingSubjectsTitle,
    copy.OnboardingNotesTitle,
    copy.OnboardingPagesTitle,
    copy.OnboardingWorkflowTitle
  ])
    await page
      .getByRole('dialog', { name, exact: true })
      .getByRole('button', { name: copy.OnboardingNext, exact: true })
      .click();

  const account = page.getByRole('dialog', { name: copy.OnboardingConnectTitle, exact: true });

  await account.getByRole('combobox').click();
  await page.getByRole('option', { name: 'ChatGPT' }).click();
  await expect(account.getByText(copy.AiSettingsDesktopOnly)).toBeVisible();
  await expect(account.getByRole('link', { name: copy.AiSettingsGetDesktopApp })).toHaveAttribute(
    'href',
    copy.DesktopDownloadUrl
  );
  await expect(account.getByRole('button', { name: copy.AiSettingsSignIn })).toHaveCount(0);
});
