import type { TestingModule } from '@nestjs/testing';
import { afterEach, describe, expect, test } from 'vite-plus/test';

import { AdmissionService, AI_PREFERENCES } from '#core/ai';
import type { AiPreferences } from '#core/ai';
import { DatabaseService } from '#core/database/database.service';
import { sql } from '#core/database/index';
import { removeDatabase, temporaryDatabase } from '#test/database-files';
import { openSettingsModule } from '#test/settings-testing';

import { defaultAgentRules } from './entities/agent-rules.entity.ts';
import { Appearance, databaseNameFor, Language } from './entities/app-settings.entity.ts';
import { LlmModel, LlmProvider } from './entities/llm-settings.entity.ts';
import { defaultQuizSettings } from './entities/quiz-settings.entity.ts';
import { defaultWorkspacePreferences } from './entities/workspace-preferences.entity.ts';
import { ModelSettingsService } from './model-settings.service.ts';
import { SettingsService } from './settings.service.ts';

let module: TestingModule | undefined;

let databasePath: string | undefined;

const invalid = { kind: 'invalid_input' };

afterEach(async () => {
  await close();

  if (databasePath) await removeDatabase(databasePath);

  databasePath = undefined;
});

async function open() {
  module = await openSettingsModule({ databasePath });

  return {
    settings: module.get(SettingsService),
    models: module.get(ModelSettingsService),
    database: module.get(DatabaseService),
    admission: module.get(AdmissionService),
    aiPreferences: module.get<AiPreferences>(AI_PREFERENCES)
  };
}

async function close() {
  const closing = module;

  module = undefined;
  await closing?.close();
}

async function reopen() {
  await close();

  return open();
}

async function run(database: DatabaseService, statement: ReturnType<typeof sql>) {
  await database.transaction([], async (tx) => tx.orm.run(statement));
}

describe('SettingsService', () => {
  test('defaults, updates, model selection and rollback', async () => {
    const { settings, models, database, aiPreferences } = await open();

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
      await expect(settings.saveQuizSettings(rejected)).rejects.toThrow(
        expect.objectContaining(invalid)
      );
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
    expect(await settings.language()).toBe(Language.ENGLISH);
    expect(await models.model('tiny')).toStrictEqual({ provider: 1, modelId: 'gpt-6-luna' });
    expect(await models.model('medium')).toStrictEqual({ provider: 1, modelId: 'gpt-6.1-sol' });
    expect(await models.model('smart')).toStrictEqual({ provider: 1, modelId: 'gpt-6.1-sol' });
    const preferences = {
      language: Language.ITALIAN,
      appearance: Appearance.LIGHT,
      zoomPercent: 125,
      onboarded: true
    };

    await settings.saveAppSettings(preferences);
    expect(await settings.appSettings()).toStrictEqual(preferences);
    expect(await settings.language()).toBe(Language.ITALIAN);
    expect(await database.read((tx) => settings.appLanguage(tx))).toBe('italian');
    await settings.saveAppSettings({ ...preferences, appearance: Appearance.SYSTEM });
    expect((await settings.appSettings()).appearance).toBe(Appearance.SYSTEM);
    await settings.saveAppSettings(preferences);
    const llm = {
      tiny: { provider: LlmProvider.CHAT_GPT, model: LlmModel.SOL },
      medium: { provider: LlmProvider.CHAT_GPT },
      smart: { provider: LlmProvider.CHAT_GPT }
    };

    await models.saveLlmSettings(llm);
    expect(await models.llmSettings()).toStrictEqual(llm);
    expect(await models.model('tiny')).toStrictEqual({ provider: 1, modelId: 'gpt-6.1-sol' });
    expect(await aiPreferences.modelFor('tiny')).toBe('gpt-6.1-sol');
    await settings.saveMaterialSettings({ sift: false });
    await settings.saveReviewSettings({ newCardsPerDay: 42 });
    expect(await settings.materialSettings()).toStrictEqual({ sift: false });
    expect(await settings.reviewSettings()).toStrictEqual({ newCardsPerDay: 42 });
    await expect(settings.saveAppSettings({ ...preferences, zoomPercent: 10 })).rejects.toThrow(
      expect.objectContaining(invalid)
    );
    await run(
      database,
      sql`CREATE TRIGGER reject_app BEFORE INSERT ON preferences WHEN NEW.scope = 'app' BEGIN SELECT RAISE(ABORT, 'rejected'); END`
    );
    await expect(settings.saveAppSettings({ ...preferences, zoomPercent: 150 })).rejects.toThrow();
    expect(await settings.appSettings()).toStrictEqual(preferences);
  });

  test('persists usernames and preserves them when older clients save app settings', async () => {
    databasePath = temporaryDatabase();
    const { settings } = await open();
    const legacy = await settings.appSettings();

    await settings.saveAppSettings({ ...legacy, username: '  Calm-Otter  ' });
    await settings.saveAppSettings({ ...legacy, onboarded: true });
    const reopened = (await reopen()).settings;

    expect(await reopened.appSettings()).toStrictEqual({
      ...legacy,
      username: 'calm-otter',
      onboarded: true
    });

    for (const username of ['a', 'two words', 'a--b', '-user', 'user-', 'a'.repeat(41)]) {
      await expect(reopened.saveAppSettings({ ...legacy, username })).rejects.toThrow(
        expect.objectContaining(invalid)
      );
    }

    expect(databaseNameFor((await reopened.appSettings()).username!)).toBe('study-calm-otter');
  });

  test('appearance controls persist bounded preferences independently of app settings', async () => {
    const { settings, database } = await open();

    await run(
      database,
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
    ).rejects.toThrow(expect.objectContaining(invalid));
    expect((await settings.appSettings()).zoomPercent).toBe(100);
    await settings.saveAppearancePreferences({ noteWidth: 'comfortable' });
    expect(await settings.appearancePreferences()).toStrictEqual({
      ...appearance,
      noteWidth: 'comfortable'
    });
  });

  test('concurrency limits resize the shared gate only once committed and after reopening', async () => {
    databasePath = temporaryDatabase();
    const { settings, database, admission } = await open();
    const saved = { maxConcurrentAi: 8, maxQueuedAi: 0 };

    expect(await settings.concurrencySettings()).toStrictEqual({
      maxConcurrentAi: 2,
      maxQueuedAi: 16
    });
    await settings.saveConcurrencySettings(saved);
    expect(await settings.concurrencySettings()).toStrictEqual(saved);
    expect(admission.limits).toStrictEqual(saved);

    for (const rejected of [
      { maxConcurrentAi: 0, maxQueuedAi: 16 },
      { maxConcurrentAi: 9, maxQueuedAi: 16 },
      { maxConcurrentAi: 1.5, maxQueuedAi: 16 },
      { maxConcurrentAi: 2, maxQueuedAi: -1 },
      { maxConcurrentAi: 2, maxQueuedAi: 65 }
    ])
      await expect(settings.saveConcurrencySettings(rejected)).rejects.toThrow(
        expect.objectContaining(invalid)
      );

    await run(
      database,
      sql`CREATE TRIGGER reject_limits BEFORE INSERT ON preferences WHEN NEW.scope = 'concurrency' BEGIN SELECT RAISE(ABORT, 'rejected'); END`
    );
    await expect(
      settings.saveConcurrencySettings({ maxConcurrentAi: 1, maxQueuedAi: 1 })
    ).rejects.toThrow();
    expect(admission.limits).toStrictEqual(saved);
    await run(database, sql`DROP TRIGGER reject_limits`);
    const reopened = await reopen();

    expect(reopened.admission.limits).toStrictEqual(saved);
  });

  test('workspace preferences merge new defaults and reject invalid updates', async () => {
    const { settings, database } = await open();

    expect(await settings.workspacePreferences()).toStrictEqual(defaultWorkspacePreferences);
    expect(await settings.textConversionStrategy()).toBe('chatgpt');
    const saved = {
      ...defaultWorkspacePreferences,
      textConversionStrategy: 'local-ocr',
      autosaveIntervalSeconds: 8,
      defaultAiDetail: 'detailed' as const,
      spellcheck: false,
      sidebarCompactNavigation: true,
      autoTitleNotes: true
    };

    await settings.saveWorkspacePreferences(saved);
    expect(await settings.workspacePreferences()).toStrictEqual(saved);
    expect(await settings.textConversionStrategy()).toBe('local-ocr');
    expect(await database.read((tx) => settings.textConversionStrategy(tx))).toBe('local-ocr');

    for (const rejected of [
      { ...saved, autosaveIntervalSeconds: 0 },
      { ...saved, autosaveIntervalSeconds: 31 },
      { ...saved, editorFontSize: 13 },
      { ...saved, readerFontSize: 25 }
    ])
      await expect(settings.saveWorkspacePreferences(rejected)).rejects.toThrow(
        expect.objectContaining(invalid)
      );

    await run(
      database,
      sql`DELETE FROM preferences WHERE scope = 'workspace' AND key IN ('spellcheck', 'sidebarCompactNavigation')`
    );
    expect(await settings.workspacePreferences()).toStrictEqual({
      ...saved,
      spellcheck: true,
      sidebarCompactNavigation: false
    });
    await run(
      database,
      sql`UPDATE preferences SET value = '999' WHERE scope = 'workspace' AND key = 'editorFontSize'`
    );
    expect(await settings.workspacePreferences()).toStrictEqual(defaultWorkspacePreferences);
  });

  test('agent rules merge missing fields and reject oversized updates', async () => {
    const { settings, database } = await open();
    const rules = {
      ...defaultAgentRules,
      pages: 'Use descriptive headings.',
      titles: 'Use Italian titles.'
    };

    expect(await settings.agentRules()).toStrictEqual(defaultAgentRules);
    await settings.saveAgentRules(rules);
    expect(await settings.agentRule('pages')).toBe(rules.pages);
    await expect(settings.saveAgentRules({ ...rules, pages: 'x'.repeat(8001) })).rejects.toThrow(
      expect.objectContaining(invalid)
    );
    await run(
      database,
      sql`DELETE FROM preferences WHERE scope = 'agent-rules' AND key = 'quizzes'`
    );
    expect(await settings.agentRules()).toStrictEqual(rules);
  });

  test('voice preferences default to silence filtering and survive reopening', async () => {
    databasePath = temporaryDatabase();
    const { settings } = await open();
    const configured = { filterSilence: false, chunkSeconds: 10, denoise: true };

    expect(await settings.voiceSettings()).toEqual({ filterSilence: true });
    await settings.saveVoiceSettings({ filterSilence: false });
    await settings.saveVoiceSettings({ chunkSeconds: 10 });
    await settings.saveVoiceSettings({ denoise: true });
    expect(await settings.voiceSettings()).toEqual(configured);
    const reopened = await reopen();

    expect(await reopened.settings.voiceSettings()).toEqual(configured);
  });

  test('adopts a first-run language only before the library saves a choice', async () => {
    databasePath = temporaryDatabase();
    const { settings } = await open();
    const defaults = await settings.appSettings();

    await settings.adoptLanguage(Language.ITALIAN);
    expect(await settings.appSettings()).toStrictEqual({ ...defaults, language: Language.ITALIAN });
    await settings.adoptLanguage(Language.ENGLISH);
    expect(await settings.language()).toBe(Language.ITALIAN);
    await expect(settings.adoptLanguage(3 as never)).rejects.toThrow(
      expect.objectContaining(invalid)
    );
    await settings.saveAppSettings({ ...defaults, language: Language.ENGLISH });
    const reopened = await reopen();

    await reopened.settings.adoptLanguage(Language.ITALIAN);
    expect(await reopened.settings.appSettings()).toStrictEqual(defaults);
  });
});
