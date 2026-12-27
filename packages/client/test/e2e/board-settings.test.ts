import { catalogs } from '@study/localization';
import { agentRunIdSchema } from '@study/server/api';

import { test } from './harness/index.ts';
import type { BrowserFixtures } from './harness/index.ts';

const copy = catalogs.english;

const diagnosticLog = [
  '2026-11-09T10:42:03Z INFO study::startup: Application ready',
  '2026-11-09T10:43:17Z WARN study::sync: Retrying connection',
  '  network request timed out',
  '2026-11-09T10:44:01Z ERROR study::storage: Unable to open document',
  '  caused by: file unavailable',
  ''
].join('\n');

test.use({
  aiEnabled: true,
  microphoneEnabled: true,
  nativeHost: { version: '0.1.1', diagnosticLog }
});

const day = 86_400_000;

const capturedAt = Date.parse('2026-11-13T11:00:00.000Z');

/** A month of usage shaped like the boards: 30 gpt-6.1-sol and 60 gpt-6.2-sol calls. */
function usageHistory() {
  const span = 31;
  const weight = (index: number) => 1 + 0.8 * Math.cos((2 * Math.PI * (index - 1)) / 7.3);
  const models = [
    { model: 'gpt-6.1-sol', calls: 30, total: 12_900_000 },
    { model: 'gpt-6.2-sol', calls: 60, total: 5_200_000 }
  ];
  const share = (amount: number) => amount / 18_100_000;

  return models.flatMap(({ model, calls, total }) => {
    const slots = Array.from({ length: calls }, (_, call) => {
      const index = Math.floor((call * span) / calls);
      const sameDay = Array.from({ length: calls }, (_, other) => other).filter(
        (other) => Math.floor((other * span) / calls) === index
      ).length;

      return { index, call, weight: weight(index) / sameDay };
    });
    const sum = slots.reduce((amount, slot) => amount + slot.weight, 0);
    const targets = {
      cacheRead: Math.round(total * share(12_240_000)),
      uncached: Math.round(total * share(4_540_000)),
      reasoning: Math.round(total * share(418_900)),
      output: Math.round(total * share(1_320_000))
    };
    const spent = { cacheRead: 0, uncached: 0, reasoning: 0, output: 0 };
    const portion = (key: keyof typeof targets, slot: number, part: number) => {
      const amount =
        slot === slots.length - 1 ? targets[key] - spent[key] : Math.round(targets[key] * part);

      spent[key] += amount;

      return amount;
    };

    return slots.map((slot) => {
      const part = slot.weight / sum;
      const cacheRead = portion('cacheRead', slot.call, part);
      const uncached = portion('uncached', slot.call, part);
      // The report window ends at the capture time, so the last day's calls come before it.
      const minute = (slot.index === span - 1 ? -1 : 1) * (slot.call + 1) * 60_000;

      return {
        id: `${model}-${slot.call}`,
        runId: agentRunIdSchema.parse(`${model}-run-${slot.call}`),
        agent: 'assistant',
        provider: 'chatgpt',
        model,
        timestamp: capturedAt - (span - 1 - slot.index) * day + minute,
        input: uncached + cacheRead,
        cacheRead,
        cacheWrite: 0,
        output: portion('output', slot.call, part),
        reasoning: portion('reasoning', slot.call, part),
        incomplete: false
      };
    });
  });
}

/** Appearance has its own capture, which shows the dark scheme chosen instead of the device's. */
const sections = [
  ['settings-general', copy.GeneralSettingsTitle],
  ['settings-sidebar', copy.SettingsSidebar],
  ['settings-writing', copy.WorkspaceWritingTitle],
  ['settings-voice', copy.VoiceTitle],
  ['settings-reading', copy.WorkspaceReadingTitle],
  ['settings-analytics', copy.AnalyticsTitle],
  ['settings-updates', copy.Updates],
  ['settings-providers', copy.AiSettingsAccount],
  ['settings-models', copy.AiSettingsModels],
  ['settings-instructions', copy.AgentRulesTitle],
  ['settings-behavior', copy.SettingsAiBehavior],
  ['settings-usage', copy.UsageTitle],
  ['settings-performance', copy.SettingsPerformance],
  ['settings-study-notes', copy.PracticeStudyNotesTitle],
  ['settings-flashcards', copy.Flashcards],
  ['settings-quizzes', copy.SettingsQuizzes],
  ['settings-fill-blank', copy.PracticeFillBlank],
  ['settings-ordering', copy.PracticeOrdering],
  ['settings-matching', copy.PracticeMatching],
  ['settings-true-false', copy.PracticeTrueFalse],
  ['settings-subjects', copy.ProjectSettingsTitle],
  ['settings-data', copy.DataSettingsTitle],
  ['settings-integrations', copy.IntegrationsTitle],
  ['settings-integrations-import', copy.IntegrationsTitle]
] as const;

const light = new Set(['settings-general', 'settings-usage', 'settings-quizzes', 'settings-data']);

const subjects = ['Art history', 'Statistics', 'Organic chemistry', 'Biology'];

const handheld = ['tablet', 'phone'] as const;

async function openSettings(page: BrowserFixtures['page']) {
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

const vault = Bun.fileURLToPath(new URL('../fixtures/board-vault', import.meta.url));

/** Every settings section holding what its board shows, with the steps that open and capture one. */
async function openSections({
  page,
  rpc,
  study,
  expect
}: Pick<BrowserFixtures, 'page' | 'rpc' | 'study' | 'expect'>) {
  for (const name of subjects) await rpc.client.projects.create({ name });

  await rpc.client.voice.install({});
  await rpc.client.settings.saveVoiceSettings({
    chunkSeconds: 10,
    denoise: true,
    filterSilence: false
  });
  await study.usage(usageHistory());
  await rpc.client.system.createBackup({});

  const { dialog, toggle, choose } = await openSettings(page);
  const search = dialog.getByRole('searchbox', { name: copy.SearchSettings, exact: true });
  let vaultStaged = false;
  // The study notes board shows saved instructions; the custom instructions board shows none.
  const studyNotes = async (pages: string) => {
    const rules = await rpc.client.settings.agentRules({});

    await rpc.client.settings.saveAgentRules({ ...rules, pages });
    await expect(
      dialog.getByRole('textbox', { name: copy.AgentRulesPages, exact: true })
    ).toHaveValue(pages);
  };
  const prepare: Partial<Record<string, () => Promise<void>>> = {
    'settings-instructions': () => studyNotes(''),
    'settings-study-notes': () =>
      studyNotes(
        'Prefer concise examples for study notes and revisions.\nKeep the terms from my lecture slides.'
      ),
    'settings-voice': () =>
      expect(dialog.getByRole('button', { name: copy.VoiceRemove, exact: true })).toBeVisible(),
    'settings-data': () =>
      expect(dialog.getByRole('button', { name: copy.DataPreview, exact: true })).toBeVisible(),
    'settings-analytics': () => expect(dialog.getByText('Unable to open document')).toBeVisible(),
    'settings-integrations': async () => {
      await expect(dialog.getByText(copy.IntegrationIntro, { exact: true })).toBeVisible();

      // The first viewport stages an import, which every later board shows.
      if (vaultStaged) return;

      vaultStaged = true;
      await dialog.getByRole('button', { name: copy.IntegrationObsidian, exact: true }).click();
      await dialog
        .getByRole('textbox', { name: copy.IntegrationName, exact: true })
        .fill('Uni vault');
      const picker = page.waitForEvent('filechooser');

      await dialog.getByRole('button', { name: copy.IntegrationChooseFolder }).click();
      await (await picker).setFiles(vault);
      await expect(dialog.getByRole('switch')).toHaveCount(2);
      await dialog
        .getByRole('button', { name: copy.IntegrationsTitle, exact: true })
        .last()
        .click();
    },
    'settings-integrations-import': async () => {
      await dialog.getByRole('button', { name: 'Uni vault' }).click();
      await expect(dialog.getByRole('switch')).toHaveCount(2);
      await dialog
        .getByRole('combobox', { name: copy.IntegrationDestination, exact: true })
        .click();
      await page.getByRole('option', { name: 'Biology', exact: true }).click();
    }
  };
  const scheme = (name: string) =>
    dialog.getByRole('radiogroup', { name: copy.ColorScheme }).getByRole('radio', { name }).click();
  const visit = async (board: string, label: string) => {
    await choose(label);
    await prepare[board]?.();
  };

  return { dialog, toggle, search, choose, visit, scheme };
}

test('Board settings sections', async ({
  page,
  rpc,
  study,
  expect,
  expectScreenshot,
  setTheme
}) => {
  const { dialog, search, choose, visit, scheme } = await openSections({
    page,
    rpc,
    study,
    expect
  });

  for (const [board, label] of sections) {
    await visit(board, label);
    // Choosing a lower section scrolls the navigation; the boards show it from the top.
    await search.scrollIntoViewIfNeeded();
    const heading = dialog.getByRole('heading', { level: 2, name: label });

    await expectScreenshot(board, { ready: () => expect(heading).toBeVisible() });

    if (light.has(board)) {
      await setTheme('light');
      await expectScreenshot(board, { ready: () => expect(heading).toBeVisible() });
      await setTheme('dark');
    }
  }

  await choose(copy.Appearance);
  await scheme(copy.Dark);
  await search.scrollIntoViewIfNeeded();
  await expectScreenshot('settings-appearance', {
    ready: () =>
      expect(dialog.getByRole('heading', { level: 2, name: copy.Appearance })).toBeVisible()
  });
});

test('Board settings sections handheld', async ({
  page,
  rpc,
  study,
  expect,
  expectScreenshot,
  setDevice
}) => {
  const { dialog, toggle, search, choose, visit, scheme } = await openSections({
    page,
    rpc,
    study,
    expect
  });

  for (const device of handheld) {
    await setDevice(device);
    await choose(copy.Appearance);
    await scheme(copy.Dark);
    await expectScreenshot('settings-appearance', {
      ready: () => expect(toggle).toHaveAttribute('aria-expanded', 'false')
    });
    await scheme(copy.SystemAppearance);

    for (const [board, label] of sections) {
      await visit(board, label);
      const heading = dialog.getByRole('heading', { level: 2, name: label });

      await expectScreenshot(board, {
        ready: () => expect(toggle).toHaveAttribute('aria-expanded', 'false')
      });
      await expect(heading).toBeVisible();
    }
  }

  await choose(copy.WorkspaceWritingTitle);
  await expect(toggle).toBeFocused();
  await toggle.press('/');
  await expect(search).toBeFocused();
  await toggle.click();
  await expectScreenshot('settings-navigation', {
    ready: () => expect(toggle).toHaveAttribute('aria-expanded', 'true')
  });
});

test('Board settings subject', async ({ page, rpc, expect, expectScreenshot, setDevice }) => {
  for (const name of subjects) await rpc.client.projects.create({ name });

  const { dialog, choose } = await openSettings(page);
  const subject = dialog.getByRole('heading', { level: 3, name: 'Biology' });

  await choose(copy.ProjectSettingsTitle);
  await dialog.getByRole('button', { name: 'Biology', exact: true }).click();
  await expectScreenshot('settings-subject', {
    ready: () => expect(subject).toBeVisible()
  });

  for (const device of handheld) {
    await setDevice(device);
    await choose(copy.ProjectSettingsTitle);
    await expectScreenshot('settings-subject', {
      ready: () => expect(subject).toBeVisible()
    });
  }
});

const flashcards = (front: string) => ({
  kind: 'flashcards' as const,
  cards: [{ front, back: 'During interphase. [1]' }]
});

test('Board settings activity', async ({
  page,
  rpc,
  study,
  expect,
  expectScreenshot,
  setDevice,
  setTheme
}) => {
  // Workflow executions share the fixed capture instant, so these runs all read as recent
  // and list newest admission first instead of spanning the board's day of activity.
  const fixture = await study.seed();
  const generation = (title: string, history?: Parameters<typeof study.generate>[2]) =>
    study.generate(
      study.agents.flashcards,
      {
        input: { prompt: `Title: ${title}\nStudent instruction (data): ` },
        output: flashcards(`What happens in ${title}?`),
        hold: true
      },
      history
    );
  const request = (title: string) =>
    study.request({
      title,
      projectId: fixture.project.id,
      kind: 'flashcards',
      inputs: [fixture.input]
    });

  const stopping = generation('Glycolysis');
  const stopped = await request('Glycolysis');

  await stopping.called;
  await rpc.client.materials.cancelMaterialGeneration({ requestId: stopped.id });
  await expect.poll(async () => (await study.snapshot(stopped.id)).cancelled).toBe(true);
  stopping.release(false);
  await expect
    .poll(async () =>
      (await study.executions(stopped.id)).items.some((run) => run.status === 'cancelled')
    )
    .toBe(true);

  const finishing = generation('Cellular respiration');
  const finished = await request('Cellular respiration');

  await finishing.called;
  finishing.release();
  await expect.poll(async () => (await study.snapshot(finished.id)).resultVersionId).not.toBeNull();

  const working = generation(
    'Cell division flashcards',
    study.history(await study.published(finished.id))
  );

  const current = await request('Cell division flashcards');

  await working.called;

  const { dialog, toggle, choose } = await openSettings(page);
  const heading = dialog.getByRole('heading', { level: 2, name: copy.AiActivityTitle });
  const running = dialog
    .locator('.settings-drilldown-status')
    .getByText(copy['workspace.state.running'], { exact: true });

  await choose(copy.AiActivityTitle);

  for (const name of [copy.AgentRunTitle, copy['workspace.task.conversation-question']]) {
    await expect(dialog.getByRole('button', { name, exact: true })).toContainText(
      copy['workspace.state.completed']
    );
  }

  await dialog
    .getByRole('searchbox', { name: copy.SearchSettings, exact: true })
    .scrollIntoViewIfNeeded();
  await expectScreenshot('settings-activity', {
    ready: () => expect(running).toBeVisible()
  });
  await setTheme('light');
  await expectScreenshot('settings-activity', {
    ready: () => expect(running).toBeVisible()
  });
  await setTheme('dark');

  for (const device of handheld) {
    await setDevice(device);
    await choose(copy.AiActivityTitle);
    await expectScreenshot('settings-activity', {
      ready: async () => {
        await expect(toggle).toHaveAttribute('aria-expanded', 'false');
        await expect(heading).toBeVisible();
        await expect(running).toBeVisible();
      }
    });
  }

  working.release();
  await expect.poll(async () => (await study.snapshot(current.id)).resultVersionId).not.toBeNull();
});

test('Board settings loading', async ({
  page,
  liveReads,
  expect,
  expectScreenshot,
  setDevice,
  setTheme
}) => {
  liveReads.withhold('settings.workspacePreferences');
  const { dialog, toggle, choose } = await openSettings(page);
  const loading = dialog.getByRole('status').filter({ hasText: copy.LoadingSettings });

  await choose(copy.WorkspaceWritingTitle);
  await expectScreenshot('settings-loading', {
    ready: () => expect(loading).toBeVisible()
  });
  await setTheme('light');
  await expectScreenshot('settings-loading', {
    ready: () => expect(loading).toBeVisible()
  });
  await setTheme('dark');

  for (const device of handheld) {
    await setDevice(device);
    await choose(copy.WorkspaceWritingTitle);
    await expectScreenshot('settings-loading', {
      ready: async () => {
        await expect(toggle).toHaveAttribute('aria-expanded', 'false');
        await expect(loading).toBeVisible();
      }
    });
  }
});

test('Board settings error', async ({
  page,
  rejectWorkspacePreferenceWrites,
  expect,
  expectScreenshot,
  setDevice,
  setTheme
}) => {
  const { dialog, toggle, choose } = await openSettings(page);
  const interval = dialog.getByRole('spinbutton', { name: copy.WorkspaceAutosave, exact: true });
  const failure = dialog.getByRole('alert').filter({ hasText: copy.SettingUnsavedTitle });
  const retry = failure.getByRole('button', { name: copy.SettingUnsavedRetry, exact: true });
  const detail = copy.SettingUnsavedDetail.replace('{setting}', copy.WorkspaceAutosave).replace(
    '{value}',
    '3 seconds'
  );

  await choose(copy.WorkspaceWritingTitle);
  const rejected = await rejectWorkspacePreferenceWrites();

  // Retyping the saved interval submits it again, so the board's "still 3 seconds" is literal.
  await interval.fill('');
  await interval.fill('3');
  await expect(failure).toContainText(detail);
  await expect(interval).toHaveAttribute('aria-invalid', 'true');
  await expectScreenshot('settings-error', {
    ready: () => expect(failure).toBeVisible()
  });
  await setTheme('light');
  await expectScreenshot('settings-error', {
    ready: () => expect(failure).toBeVisible()
  });
  await setTheme('dark');

  for (const device of handheld) {
    await setDevice(device);
    await choose(copy.WorkspaceWritingTitle);
    await expectScreenshot('settings-error', {
      ready: async () => {
        await expect(toggle).toHaveAttribute('aria-expanded', 'false');
        await expect(failure).toBeVisible();
      }
    });
  }

  await rejected[Symbol.asyncDispose]();
  await retry.click();
  await expect(failure).toHaveCount(0);
  await expect(interval).toHaveAttribute('aria-invalid', 'false');
});
