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

test.browser.stable('Parity settings sections', async ({ page, expect, expectScreenshot }) => {
  await page.goto('/notes');
  await page.getByRole('button', { name: copy.Settings, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: copy.Settings });
  const toggle = dialog.getByRole('button', { name: copy.Settings, exact: true });
  const choose = async (label: string) => {
    if ((await toggle.isVisible()) && (await toggle.getAttribute('aria-expanded')) === 'false')
      await toggle.click();

    await dialog.getByRole('navigation').getByRole('button', { name: label, exact: true }).click();
  };

  for (const [board, label] of sections) {
    await choose(label);
    const heading = dialog.getByRole('heading', { level: 2, name: label });

    await expectScreenshot(board, {
      target: 'viewport',
      ready: () => expect(heading).toBeVisible()
    });

    if (light.has(board))
      await expectScreenshot(board, {
        target: 'viewport',
        theme: 'light',
        ready: () => expect(heading).toBeVisible()
      });
  }

  for (const [suffix, width] of [
    ['Tablet', 834],
    ['Phone', 390]
  ] as const) {
    await page.setViewportSize({ width, height: 844 });

    for (const [board, label] of sections) {
      await choose(label);
      const heading = dialog.getByRole('heading', { level: 2, name: label });

      await expectScreenshot(`${board}${suffix}`, {
        target: 'viewport',
        ready: () => expect(toggle).toHaveAttribute('aria-expanded', 'false')
      });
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
