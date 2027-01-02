import { catalogs } from '@study/localization';
import { Language } from '@study/server/api';
import type { Locator, Page } from 'playwright';

import { expect } from './assertions.ts';
import type { openWebStack } from './stack.ts';
import type { createStudyMaterials } from './study-materials.ts';
import type { Journey } from './testing.ts';

type App = Awaited<ReturnType<typeof openWebStack>>['app'];

type Account = Omit<Parameters<App['account']['connect']>[0], 'refreshToken'>;

type Copy = (typeof catalogs)[keyof typeof catalogs];

type Capture = (words: Copy) => Promise<void>;

const copy = catalogs.english;

const openSettings = new RegExp(
  `^(${Object.values(catalogs)
    .flatMap((words) => [words.AiReadinessOpenSettings, words.AiReadinessConnectShort])
    .join('|')})$`
);

/** The way from a feature that needs an AI provider to Settings > AI models, and back. */
export function aiSettings(
  { page, setDevice, setTheme }: Pick<Journey, 'setDevice' | 'setTheme'> & { page: Page },
  app: App,
  study: ReturnType<typeof createStudyMaterials>
) {
  const dialog = (words = copy as Copy) =>
    page.getByRole('dialog', { name: words.Settings, exact: true });
  const models = (words = copy as Copy) =>
    dialog(words).getByRole('heading', { name: words.AiSettingsTitle, exact: true });

  /** The only way to Settings opens AI models over whatever it is on, without leaving the page. */
  async function open(action: Locator, words?: Copy) {
    const url = page.url();

    await expect(action).toHaveCount(1);
    await action.click();
    await expect(models(words)).toBeVisible();
    expect(page.url()).toBe(url);
  }

  /** Takes the same picture on the desktop in both themes. */
  async function inThemes(capture: Capture) {
    await capture(copy);
    await setTheme('light');
    await capture(copy);
    await setTheme('dark');
  }

  /** Takes the same picture on the tablet and the phone, which ends the desktop part of a journey. */
  async function onHandhelds(capture: Capture) {
    await setDevice('tablet');
    await capture(copy);
    await setDevice('phone');
    await capture(copy);
  }

  return {
    dialog,
    /** The heading that shows the dialog is on AI models. */
    models,
    /** The way to Settings inside `scope`, which the phone composer shortens to “Connect AI”. */
    action: (scope: Locator) => scope.getByRole('button', { name: openSettings }),
    open,
    /** Opens AI models, then closes them back to the same page. */
    async visit(action: Locator, words?: Copy) {
      const url = page.url();

      await open(action, words);
      await dialog(words).press('Escape');
      await expect(dialog(words)).toBeHidden();
      expect(page.url()).toBe(url);
    },
    /** Each call is a new account change, which is what resumes work waiting for the provider. */
    reconnect: (account: Partial<Account> = {}) =>
      app.account.connect({
        subject: 'e2e-student',
        clientId: 'e2e',
        ...account,
        refreshToken: `e2e-${crypto.randomUUID()}`
      }),
    inThemes,
    onHandhelds,
    /** One state in every layout, ending on the phone and, when asked, there in Italian too. */
    async everywhere(capture: Capture, { italian = false } = {}) {
      await inThemes(capture);
      await onHandhelds(capture);

      if (!italian) return;

      await study.settings({ language: Language.ITALIAN });
      await capture(catalogs.italian);
      await study.settings({ language: Language.ENGLISH });
    }
  };
}
