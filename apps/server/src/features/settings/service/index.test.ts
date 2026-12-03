import { quizSettingsSchema } from '@study/contracts';
/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Checks settings defaults, updates, model validation, and transactional rollback    │
 * │ against SQLite.                                                                          │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Exercises settings defaults, updates, model selection and rollback use SQLite.         │
 * │ - Checks focused behavior using the file’s test fixtures.                                │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Builds feature behavior through its service, store, RPC, or workflow test layer;         │
 * │ fixtures stay local to these tests.                                                      │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import {
  defaultQuizSettings,
  defaultAgentRules,
  defaultWorkspacePreferences,
  Appearance,
  Language,
  LlmModel,
  LlmProvider
} from '@study/contracts';
import { sql } from '@study/db';
import { test } from '@study/testing';
import { Schema } from 'effect';

import { Settings } from '#server/features/settings/index';

const invalid = { kind: 'invalid_input' };

async function openSettings(feature: test.server.Context['feature']) {
  const host = await feature(Settings.layer);

  return { orm: host.context.db.orm, settings: await host.use(Settings) };
}

test.server.stable(
  'settings defaults, updates, model selection and rollback use SQLite',
  async ({ feature, expect }) => {
    const { settings, orm } = await openSettings(feature);

    expect(await settings.quizSettings()).toStrictEqual(defaultQuizSettings);
    const quiz = {
      ...defaultQuizSettings,
      feedbackTiming: 'immediate' as const,
      questionCount: 3,
      questionOrder: 'shuffle' as const,
      shuffleChoices: false,
      questionKind: 'open' as const,
      practice: { matching: { questionCount: 4, difficulty: 'challenging' as const } }
    };

    await settings.saveQuizSettings(quiz);
    expect(await settings.quizSettings()).toStrictEqual(quiz);

    for (const rejected of [
      { ...quiz, questionCount: 0 },
      { ...quiz, practice: { matching: { questionCount: 11, difficulty: 'easy' as const } } }
    ]) {
      await expect(settings.saveQuizSettings(rejected)).rejects.toMatchObject(invalid);
      expect(await settings.quizSettings()).toStrictEqual(quiz);
    }

    expect(await settings.appSettings()).toStrictEqual({
      language: Language.ENGLISH,
      appearance: Appearance.DARK,
      zoomPercent: 100,
      onboarded: false
    });
    expect(await settings.materialSettings()).toStrictEqual({ sift: true });
    expect(await settings.reviewSettings()).toStrictEqual({ newCardsPerDay: 20 });
    expect(await settings.language()).toBe('english');
    expect(await settings.model('tiny')).toStrictEqual({ provider: 1, modelId: 'gpt-6-luna' });
    expect(await settings.model('medium')).toStrictEqual({ provider: 1, modelId: 'gpt-6.1-sol' });
    expect(await settings.model('smart')).toStrictEqual({ provider: 1, modelId: 'gpt-6.1-sol' });
    const app = {
      language: Language.ITALIAN,
      appearance: Appearance.LIGHT,
      zoomPercent: 125,
      onboarded: true
    };

    await settings.saveAppSettings(app);
    expect(await settings.appSettings()).toStrictEqual(app);
    expect(await settings.language()).toBe('italian');
    await settings.saveAppSettings({ ...app, appearance: Appearance.SYSTEM });
    expect((await settings.appSettings()).appearance).toBe(Appearance.SYSTEM);
    await settings.saveAppSettings(app);
    const llm = {
      tiny: { provider: LlmProvider.CHAT_GPT, model: LlmModel.ASTRA },
      medium: { provider: LlmProvider.CHAT_GPT },
      smart: { provider: LlmProvider.CHAT_GPT }
    };

    await settings.saveLlmSettings(llm);
    expect(await settings.llmSettings()).toStrictEqual({
      ...llm,
      tiny: { provider: LlmProvider.CHAT_GPT, model: LlmModel.SOL }
    });
    expect(await settings.model('tiny')).toStrictEqual({ provider: 1, modelId: 'gpt-6.1-sol' });
    const pin = orm.get<{ value: string }>(
      sql`SELECT value FROM preferences WHERE scope = 'llm' AND key = 'tiny'`
    );

    expect(JSON.parse(pin!.value)).toEqual({ provider: 1, model: LlmModel.SOL });
    orm.run(
      sql`UPDATE preferences SET value = ${JSON.stringify(LlmModel.ASTRA)} WHERE scope = 'llm' AND key = 'tiny'`
    );
    expect((await settings.llmSettings()).tiny.model).toBe(LlmModel.SOL);
    expect((await settings.model('tiny')).modelId).toBe('gpt-6.1-sol');
    await settings.saveMaterialSettings({ sift: false });
    await settings.saveReviewSettings({ newCardsPerDay: 42 });
    expect(await settings.materialSettings()).toStrictEqual({ sift: false });
    expect(await settings.reviewSettings()).toStrictEqual({ newCardsPerDay: 42 });
    await expect(settings.saveAppSettings({ ...app, zoomPercent: 10 })).rejects.toMatchObject(
      invalid
    );
    expect(await settings.appSettings()).toStrictEqual(app);
    orm.run(
      sql`CREATE TRIGGER reject_app BEFORE INSERT ON preferences WHEN NEW.scope = 'app' BEGIN SELECT RAISE(ABORT, 'rejected'); END`
    );
    await expect(settings.saveAppSettings({ ...app, zoomPercent: 150 })).rejects.toBeDefined();
    expect(await settings.appSettings()).toStrictEqual(app);
  }
);

test.server.stable(
  'appearance controls persist bounded preferences independently of app settings',
  async ({ feature, expect }) => {
    const { settings, orm } = await openSettings(feature);

    orm.run(
      sql`INSERT INTO preferences (scope, key, value) VALUES ('appearance', 'contrast', '105')`
    );
    expect(await settings.appearancePreferences()).toStrictEqual({
      contrast: 105,
      glassOpacity: 80,
      animationDurationMs: 150,
      noteWidth: 'full',
      noteEditorDock: 'side'
    });
    const appearance = {
      contrast: 115,
      glassOpacity: 90,
      animationDurationMs: 0,
      noteWidth: 'wide' as const,
      noteEditorDock: 'bottom' as const
    };

    await settings.saveAppearancePreferences(appearance);
    expect(await settings.appearancePreferences()).toStrictEqual(appearance);
    await expect(
      settings.saveAppearancePreferences({ ...appearance, contrast: 999 })
    ).rejects.toMatchObject(invalid);
    expect((await settings.appearancePreferences()).contrast).toBe(115);
    expect((await settings.appSettings()).zoomPercent).toBe(100);
    await settings.saveAppearancePreferences({ noteWidth: 'comfortable' });
    expect(await settings.appearancePreferences()).toStrictEqual({
      ...appearance,
      noteWidth: 'comfortable'
    });
  }
);

test.server.stable(
  'concurrency settings persist and reject invalid limits without changing saved capacity',
  async ({ feature, expect }) => {
    const { settings } = await openSettings(feature);
    const saved = { maxConcurrentAi: 8, maxQueuedAi: 0 };

    expect(await settings.concurrencySettings()).toStrictEqual({
      maxConcurrentAi: 2,
      maxQueuedAi: 16
    });
    await settings.saveConcurrencySettings(saved);
    expect(await settings.concurrencySettings()).toStrictEqual(saved);

    for (const rejected of [
      { maxConcurrentAi: 0, maxQueuedAi: 16 },
      { maxConcurrentAi: 9, maxQueuedAi: 16 },
      { maxConcurrentAi: 1.5, maxQueuedAi: 16 },
      { maxConcurrentAi: 2, maxQueuedAi: -1 },
      { maxConcurrentAi: 2, maxQueuedAi: 65 }
    ])
      await expect(settings.saveConcurrencySettings(rejected)).rejects.toMatchObject(invalid);

    expect(await settings.concurrencySettings()).toStrictEqual(saved);
    expect((await settings.appSettings()).zoomPercent).toBe(100);
  }
);

test.server.stable(
  'workspace preferences persist in SQLite, merge new defaults and reject invalid updates',
  async ({ feature, expect }) => {
    const { settings, orm } = await openSettings(feature);

    expect(await settings.workspacePreferences()).toStrictEqual(defaultWorkspacePreferences);
    const saved = {
      ...defaultWorkspacePreferences,
      autosaveIntervalSeconds: 8,
      defaultAiDetail: 'detailed' as const,
      spellcheck: false,
      sidebarCompactNavigation: true,
      autoTitleNotes: true
    };

    await settings.saveWorkspacePreferences(saved);
    expect(await settings.workspacePreferences()).toStrictEqual(saved);

    for (const rejected of [
      { ...saved, autosaveIntervalSeconds: 0 },
      { ...saved, autosaveIntervalSeconds: 31 },
      { ...saved, autosaveIntervalSeconds: 1.5 },
      { ...saved, editorFontSize: 13 },
      { ...saved, readerFontSize: 25 }
    ])
      await expect(settings.saveWorkspacePreferences(rejected)).rejects.toMatchObject(invalid);

    expect(await settings.workspacePreferences()).toStrictEqual(saved);
    orm.run(
      sql`DELETE FROM preferences WHERE scope = 'workspace' AND key IN ('spellcheck', 'sidebarCompactNavigation')`
    );
    expect(await settings.workspacePreferences()).toStrictEqual({
      ...saved,
      spellcheck: true,
      sidebarCompactNavigation: false
    });
    orm.run(
      sql`UPDATE preferences SET value = '999' WHERE scope = 'workspace' AND key = 'editorFontSize'`
    );
    expect(await settings.workspacePreferences()).toStrictEqual(defaultWorkspacePreferences);
  }
);

test.server.stable(
  'older quiz preferences receive generation defaults during decoding',
  ({ expect }) => {
    const previous = {
      questionCount: 3,
      questionOrder: 'source',
      shuffleChoices: true,
      questionKind: 'choice'
    };

    expect(Schema.decodeUnknownSync(quizSettingsSchema)(previous)).toEqual({
      ...previous,
      feedbackTiming: 'end',
      choiceCount: 4,
      difficulty: 'balanced'
    });
  }
);

test.server.stable(
  'agent rules persist, merge missing fields and reject oversized updates atomically',
  async ({ feature, expect }) => {
    const { settings, orm } = await openSettings(feature);

    expect(await settings.agentRules()).toStrictEqual(defaultAgentRules);
    const rules = {
      ...defaultAgentRules,
      pages: 'Use descriptive headings.',
      titles: 'Use Italian titles.'
    };

    await settings.saveAgentRules(rules);
    expect(await settings.agentRules()).toStrictEqual(rules);
    await expect(
      settings.saveAgentRules({ ...rules, pages: 'x'.repeat(8001) })
    ).rejects.toMatchObject(invalid);
    expect(await settings.agentRules()).toStrictEqual(rules);
    orm.run(sql`DELETE FROM preferences WHERE scope = 'agent-rules' AND key = 'quizzes'`);
    expect(await settings.agentRules()).toStrictEqual(rules);
    await settings.saveAgentRules(defaultAgentRules);
    expect(await settings.agentRules()).toStrictEqual(defaultAgentRules);
  }
);

test.server.stable(
  'discovered models round-trip and unpinned providers require an explicit choice',
  async ({ feature, expect }) => {
    const { settings } = await openSettings(feature);
    const selection = {
      tiny: { provider: 'deepseek' },
      medium: { provider: 'anthropic', model: 'claude-sonnet-5-5' },
      smart: { provider: 1 as const }
    };

    await settings.refreshModelCatalog({ anthropic: ['claude-sonnet-5-5'] }, []);
    await settings.saveLlmSettings(selection);
    expect(await settings.llmSettings()).toStrictEqual(selection);
    await expect(settings.model('tiny')).rejects.toMatchObject({ kind: 'config' });
    expect(await settings.model('medium')).toStrictEqual({
      provider: 'anthropic',
      modelId: 'claude-sonnet-5-5'
    });
    expect(await settings.model('medium', LlmProvider.CHAT_GPT)).toStrictEqual({
      provider: LlmProvider.CHAT_GPT,
      modelId: 'gpt-6.1-sol'
    });
    await expect(
      settings.saveLlmSettings({ ...selection, tiny: { provider: 'unknown' } })
    ).rejects.toMatchObject(invalid);
    await expect(
      settings.saveLlmSettings({
        ...selection,
        medium: { provider: 'anthropic', model: 'undeclared-model' }
      })
    ).rejects.toMatchObject(invalid);
    await settings.refreshModelCatalog({ anthropic: [] }, []);
    await settings.saveLlmSettings(selection);
    await expect(
      settings.saveModelTier({ tier: 'smart', setup: selection.medium })
    ).rejects.toMatchObject(invalid);
    expect(await settings.llmSettings()).toStrictEqual(selection);
  }
);

test.server.stable(
  'voice preferences default to silence filtering and survive reopening',
  async ({ feature, expect }) => {
    const host = await feature(Settings.layer);
    const settings = await host.use(Settings);
    const configured = { filterSilence: false, chunkSeconds: 10, denoise: true };

    expect(await settings.voiceSettings()).toEqual({ filterSilence: true });
    await Promise.all([
      settings.saveVoiceSettings({ filterSilence: false }),
      settings.saveVoiceSettings({ chunkSeconds: 10 }),
      settings.saveVoiceSettings({ denoise: true })
    ]);
    expect(await settings.voiceSettings()).toEqual(configured);
    await host.reopen();
    expect(await (await host.use(Settings)).voiceSettings()).toEqual(configured);
  }
);
