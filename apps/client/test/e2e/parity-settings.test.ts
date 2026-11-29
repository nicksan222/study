import { catalogs } from '@study/localization';
import { test } from '@study/testing';

const copy = catalogs.english;

test.browser.use({ aiEnabled: true });

const sections = [
  ['SettingsGeneral', copy.GeneralSettingsTitle],
  ['SettingsAppearance', copy.Appearance],
  ['SettingsSidebar', copy.SettingsSidebar],
  ['SettingsWriting', copy.WorkspaceWritingTitle],
  ['SettingsVoice', copy.VoiceTitle],
  ['SettingsReading', copy.WorkspaceReadingTitle],
  ['SettingsAnalytics', copy.AnalyticsTitle],
  ['SettingsUpdates', copy.Updates],
  ['SettingsProviders', copy.AiSettingsAccount],
  ['SettingsModels', copy.AiSettingsModels],
  ['SettingsInstructions', copy.AgentRulesTitle],
  ['SettingsBehavior', copy.SettingsAiBehavior],
  ['SettingsActivity', copy.AiActivityTitle],
  ['SettingsUsage', copy.UsageTitle],
  ['SettingsPerformance', copy.SettingsPerformance],
  ['SettingsStudyNotes', copy.PracticeStudyNotesTitle],
  ['SettingsFlashcards', copy.Flashcards],
  ['SettingsQuizzes', copy.SettingsQuizzes],
  ['SettingsFillBlank', copy.PracticeFillBlank],
  ['SettingsOrdering', copy.PracticeOrdering],
  ['SettingsMatching', copy.PracticeMatching],
  ['SettingsTrueFalse', copy.PracticeTrueFalse],
  ['SettingsSubjects', copy.ProjectSettingsTitle],
  ['SettingsData', copy.DataSettingsTitle],
  ['SettingsIntegrations', copy.IntegrationsTitle]
] as const;

const light = new Set(['SettingsGeneral', 'SettingsUsage', 'SettingsQuizzes', 'SettingsData']);

const subjects = ['Art history', 'Statistics', 'Organic chemistry', 'Biology'];

const handheld = [
  ['Tablet', 834],
  ['Phone', 390]
] as const;

async function openSettings(page: test.browser.Context['page']) {
  await page.goto('/notes');
  await page.getByRole('button', { name: copy.Settings, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: copy.Settings });
  const toggle = dialog.getByRole('button', { name: copy.Settings, exact: true });
  const choose = async (label: string) => {
    if ((await toggle.isVisible()) && (await toggle.getAttribute('aria-expanded')) === 'false')
      await toggle.click();

    await dialog.getByRole('navigation').getByRole('button', { name: label, exact: true }).click();
  };

  return { dialog, toggle, choose };
}

test.browser.stable('Parity settings sections', async ({ page, rpc, expect, expectScreenshot }) => {
  for (const name of subjects) await rpc.runPromise(rpc.client['projects.createProject']({ name }));

  const { dialog, toggle, choose } = await openSettings(page);
  const scheme = (name: string) =>
    dialog.getByRole('radiogroup', { name: copy.ColorScheme }).getByRole('radio', { name }).click();
  const capture = async (board: string, label: string, ready: () => Promise<void>) => {
    if (label === copy.Appearance) await scheme(copy.Dark);

    await expectScreenshot(board, { target: 'viewport', ready });

    if (label === copy.Appearance) await scheme(copy.SystemAppearance);
  };

  for (const [board, label] of sections) {
    await choose(label);
    const heading = dialog.getByRole('heading', { level: 2, name: label });

    await capture(board, label, () => expect(heading).toBeVisible());

    if (light.has(board))
      await expectScreenshot(board, {
        target: 'viewport',
        theme: 'light',
        ready: () => expect(heading).toBeVisible()
      });
  }

  for (const [suffix, width] of handheld) {
    await page.setViewportSize({ width, height: 844 });

    for (const [board, label] of sections) {
      await choose(label);
      const heading = dialog.getByRole('heading', { level: 2, name: label });

      await capture(`${board}${suffix}`, label, () =>
        expect(toggle).toHaveAttribute('aria-expanded', 'false')
      );
      await expect(heading).toBeVisible();
    }
  }

  await choose(copy.WorkspaceWritingTitle);
  await toggle.click();
  await expectScreenshot('SettingsMobile', {
    target: 'viewport',
    ready: () => expect(toggle).toHaveAttribute('aria-expanded', 'true')
  });
});

test.browser.stable('Parity settings subject', async ({ page, rpc, expect, expectScreenshot }) => {
  for (const name of subjects) await rpc.runPromise(rpc.client['projects.createProject']({ name }));

  const { dialog, choose } = await openSettings(page);
  const subject = dialog.getByRole('heading', { level: 3, name: 'Biology' });

  await choose(copy.ProjectSettingsTitle);
  await dialog.getByRole('button', { name: 'Biology', exact: true }).click();
  await expectScreenshot('SettingsSubject', {
    target: 'viewport',
    ready: () => expect(subject).toBeVisible()
  });

  for (const [suffix, width] of handheld) {
    await page.setViewportSize({ width, height: 844 });
    await choose(copy.ProjectSettingsTitle);
    await expectScreenshot(`SettingsSubject${suffix}`, {
      target: 'viewport',
      ready: () => expect(subject).toBeVisible()
    });
  }
});
