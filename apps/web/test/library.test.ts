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

test('A second tab explains that Study is open elsewhere and takes over when the first closes', async ({
  page,
  context
}) => {
  await page.goto('notes');
  await finishSetup(page);
  await page
    .getByRole('textbox', { name: copy.NoteCompose, exact: true })
    .fill('Tide table\n\nHigh water at noon.');
  await expect(page).toHaveURL(/\/notes\/\d+$/);
  await expect(page.getByRole('status').filter({ hasText: copy.Saved })).toBeVisible();

  const second = await context.newPage();

  await second.goto(page.url());
  await expect(second.getByRole('alert')).toContainText(copy.OpenElsewhereTitle);
  await expect(second.getByRole('alert')).toContainText(copy.OpenElsewhereDescription);

  await page.close();
  await expect(
    second.getByRole('textbox', { name: copy.NotePageEditor, exact: true })
  ).toContainText('High water at noon.');
  await expect(second.getByText(copy.OpenElsewhereTitle)).toHaveCount(0);

  // The waiting tab cannot read the library, yet speaks the language chosen in it.
  await second.goto('settings');
  await second.getByRole('button', { name: copy.GeneralSettingsTitle, exact: true }).click();
  await second.getByRole('combobox', { name: copy.GeneralSettingsLanguage, exact: true }).click();
  await second.getByRole('option', { name: copy.ItalianOwnName, exact: true }).click();
  await expect(second.locator('html')).toHaveAttribute('lang', 'it');

  const third = await context.newPage();

  await third.goto('notes');
  await expect(third.getByRole('alert')).toContainText(catalogs.italian.OpenElsewhereTitle);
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
