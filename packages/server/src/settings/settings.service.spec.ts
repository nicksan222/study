import type { TestingModule } from '@nestjs/testing';
import { afterEach, describe, expect, test } from 'vite-plus/test';

import { AdmissionService, AI_PREFERENCES } from '#core/ai';
import type { AiPreferences } from '#core/ai';
import { DatabaseService } from '#core/database/database.service';
import { sql } from '#core/database/index';
import { removeDatabase, temporaryDatabase } from '#test/database-files';
import { openSettingsModule } from '#test/settings-testing';

import { defaultAgentRules } from './entities/agent-rules.entity.ts';
import { Appearance, Language } from './entities/app-settings.entity.ts';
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

function run(database: DatabaseService, statement: ReturnType<typeof sql>) {
  database.transaction([], (tx) => tx.orm.run(statement));
}

describe('SettingsService', () => {
  test('defaults, updates, model selection and rollback', async () => {
    const { settings, models, database, aiPreferences } = await open();

    expect(settings.quizSettings()).toStrictEqual(defaultQuizSettings);
    const quiz = {
      ...defaultQuizSettings,
      feedbackTiming: 'immediate' as const,
      questionCount: 3,
      questionOrder: 'shuffle' as const,
      shuffleChoices: false,
      questionKind: 'open' as const,
      practice: { matching: { questionCount: 4, difficulty: 'challenging' as const } }
    };

    settings.saveQuizSettings(quiz);
    expect(settings.quizSettings()).toStrictEqual(quiz);

    for (const rejected of [
      { ...quiz, questionCount: 0 },
      { ...quiz, practice: { matching: { questionCount: 11, difficulty: 'easy' as const } } }
    ]) {
      expect(() => settings.saveQuizSettings(rejected)).toThrow(expect.objectContaining(invalid));
      expect(settings.quizSettings()).toStrictEqual(quiz);
    }

    expect(settings.appSettings()).toStrictEqual({
      language: Language.ENGLISH,
      appearance: Appearance.DARK,
      zoomPercent: 100,
      onboarded: false
    });
    expect(settings.materialSettings()).toStrictEqual({ sift: true });
    expect(settings.reviewSettings()).toStrictEqual({ newCardsPerDay: 20 });
    expect(await settings.language()).toBe(Language.ENGLISH);
    expect(models.model('tiny')).toStrictEqual({ provider: 1, modelId: 'gpt-6-luna' });
    expect(models.model('medium')).toStrictEqual({ provider: 1, modelId: 'gpt-6.1-sol' });
    expect(models.model('smart')).toStrictEqual({ provider: 1, modelId: 'gpt-6.1-sol' });
    const preferences = {
      language: Language.ITALIAN,
      appearance: Appearance.LIGHT,
      zoomPercent: 125,
      onboarded: true
    };

    settings.saveAppSettings(preferences);
    expect(settings.appSettings()).toStrictEqual(preferences);
    expect(await settings.language()).toBe(Language.ITALIAN);
    expect(database.read((tx) => settings.appLanguage(tx))).toBe('italian');
    settings.saveAppSettings({ ...preferences, appearance: Appearance.SYSTEM });
    expect(settings.appSettings().appearance).toBe(Appearance.SYSTEM);
    settings.saveAppSettings(preferences);
    const llm = {
      tiny: { provider: LlmProvider.CHAT_GPT, model: LlmModel.SOL },
      medium: { provider: LlmProvider.CHAT_GPT },
      smart: { provider: LlmProvider.CHAT_GPT }
    };

    await models.saveLlmSettings(llm);
    expect(models.llmSettings()).toStrictEqual(llm);
    expect(models.model('tiny')).toStrictEqual({ provider: 1, modelId: 'gpt-6.1-sol' });
    expect(await aiPreferences.modelFor('tiny')).toBe('gpt-6.1-sol');
    settings.saveMaterialSettings({ sift: false });
    settings.saveReviewSettings({ newCardsPerDay: 42 });
    expect(settings.materialSettings()).toStrictEqual({ sift: false });
    expect(settings.reviewSettings()).toStrictEqual({ newCardsPerDay: 42 });
    expect(() => settings.saveAppSettings({ ...preferences, zoomPercent: 10 })).toThrow(
      expect.objectContaining(invalid)
    );
    run(
      database,
      sql`CREATE TRIGGER reject_app BEFORE INSERT ON preferences WHEN NEW.scope = 'app' BEGIN SELECT RAISE(ABORT, 'rejected'); END`
    );
    expect(() => settings.saveAppSettings({ ...preferences, zoomPercent: 150 })).toThrow();
    expect(settings.appSettings()).toStrictEqual(preferences);
  });

  test('appearance controls persist bounded preferences independently of app settings', async () => {
    const { settings, database } = await open();

    run(
      database,
      sql`INSERT INTO preferences (scope, key, value) VALUES ('appearance', 'contrast', '105')`
    );
    expect(settings.appearancePreferences()).toStrictEqual({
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

    settings.saveAppearancePreferences(appearance);
    expect(settings.appearancePreferences()).toStrictEqual(appearance);
    expect(() => settings.saveAppearancePreferences({ ...appearance, contrast: 999 })).toThrow(
      expect.objectContaining(invalid)
    );
    expect(settings.appSettings().zoomPercent).toBe(100);
    settings.saveAppearancePreferences({ noteWidth: 'comfortable' });
    expect(settings.appearancePreferences()).toStrictEqual({
      ...appearance,
      noteWidth: 'comfortable'
    });
  });

  test('concurrency limits resize the shared gate only once committed and after reopening', async () => {
    databasePath = temporaryDatabase();
    const { settings, database, admission } = await open();
    const saved = { maxConcurrentAi: 8, maxQueuedAi: 0 };

    expect(settings.concurrencySettings()).toStrictEqual({ maxConcurrentAi: 2, maxQueuedAi: 16 });
    await settings.saveConcurrencySettings(saved);
    expect(settings.concurrencySettings()).toStrictEqual(saved);
    expect(admission.limits).toStrictEqual(saved);

    for (const rejected of [
      { maxConcurrentAi: 0, maxQueuedAi: 16 },
      { maxConcurrentAi: 9, maxQueuedAi: 16 },
      { maxConcurrentAi: 1.5, maxQueuedAi: 16 },
      { maxConcurrentAi: 2, maxQueuedAi: -1 },
      { maxConcurrentAi: 2, maxQueuedAi: 65 }
    ])
      expect(() => settings.saveConcurrencySettings(rejected)).toThrow(
        expect.objectContaining(invalid)
      );

    run(
      database,
      sql`CREATE TRIGGER reject_limits BEFORE INSERT ON preferences WHEN NEW.scope = 'concurrency' BEGIN SELECT RAISE(ABORT, 'rejected'); END`
    );
    expect(() =>
      settings.saveConcurrencySettings({ maxConcurrentAi: 1, maxQueuedAi: 1 })
    ).toThrow();
    expect(admission.limits).toStrictEqual(saved);
    const reopened = await reopen();

    expect(reopened.admission.limits).toStrictEqual(saved);
  });

  test('workspace preferences merge new defaults and reject invalid updates', async () => {
    const { settings, database } = await open();

    expect(settings.workspacePreferences()).toStrictEqual(defaultWorkspacePreferences);
    expect(settings.textConversionStrategy()).toBe('chatgpt');
    const saved = {
      ...defaultWorkspacePreferences,
      textConversionStrategy: 'local-ocr',
      autosaveIntervalSeconds: 8,
      defaultAiDetail: 'detailed' as const,
      spellcheck: false,
      sidebarCompactNavigation: true,
      autoTitleNotes: true
    };

    settings.saveWorkspacePreferences(saved);
    expect(settings.workspacePreferences()).toStrictEqual(saved);
    expect(settings.textConversionStrategy()).toBe('local-ocr');
    expect(database.read((tx) => settings.textConversionStrategy(tx))).toBe('local-ocr');

    for (const rejected of [
      { ...saved, autosaveIntervalSeconds: 0 },
      { ...saved, autosaveIntervalSeconds: 31 },
      { ...saved, editorFontSize: 13 },
      { ...saved, readerFontSize: 25 }
    ])
      expect(() => settings.saveWorkspacePreferences(rejected)).toThrow(
        expect.objectContaining(invalid)
      );

    run(
      database,
      sql`DELETE FROM preferences WHERE scope = 'workspace' AND key IN ('spellcheck', 'sidebarCompactNavigation')`
    );
    expect(settings.workspacePreferences()).toStrictEqual({
      ...saved,
      spellcheck: true,
      sidebarCompactNavigation: false
    });
    run(
      database,
      sql`UPDATE preferences SET value = '999' WHERE scope = 'workspace' AND key = 'editorFontSize'`
    );
    expect(settings.workspacePreferences()).toStrictEqual(defaultWorkspacePreferences);
  });

  test('agent rules merge missing fields and reject oversized updates', async () => {
    const { settings, database } = await open();
    const rules = {
      ...defaultAgentRules,
      pages: 'Use descriptive headings.',
      titles: 'Use Italian titles.'
    };

    expect(settings.agentRules()).toStrictEqual(defaultAgentRules);
    settings.saveAgentRules(rules);
    expect(await settings.agentRule('pages')).toBe(rules.pages);
    expect(() => settings.saveAgentRules({ ...rules, pages: 'x'.repeat(8001) })).toThrow(
      expect.objectContaining(invalid)
    );
    run(database, sql`DELETE FROM preferences WHERE scope = 'agent-rules' AND key = 'quizzes'`);
    expect(settings.agentRules()).toStrictEqual(rules);
  });

  test('voice preferences default to silence filtering and survive reopening', async () => {
    databasePath = temporaryDatabase();
    const { settings } = await open();
    const configured = { filterSilence: false, chunkSeconds: 10, denoise: true };

    expect(settings.voiceSettings()).toEqual({ filterSilence: true });
    settings.saveVoiceSettings({ filterSilence: false });
    settings.saveVoiceSettings({ chunkSeconds: 10 });
    settings.saveVoiceSettings({ denoise: true });
    expect(settings.voiceSettings()).toEqual(configured);
    const reopened = await reopen();

    expect(reopened.settings.voiceSettings()).toEqual(configured);
  });

  test('the library storage mode starts unchosen and keeps a supported choice across reopening', async () => {
    databasePath = temporaryDatabase();
    const { settings } = await open();

    expect(settings.storageSettings()).toStrictEqual({ mode: null });
    expect(() => settings.saveStorageSettings({ mode: 'turso' } as never)).toThrow(
      expect.objectContaining(invalid)
    );
    expect(settings.storageSettings()).toStrictEqual({ mode: null });
    settings.saveStorageSettings({ mode: 'local' });
    const reopened = await reopen();

    expect(reopened.settings.storageSettings()).toStrictEqual({ mode: 'local' });
  });

  test('a library without a saved language saves the preferred one and keeps a saved choice', async () => {
    databasePath = temporaryDatabase();
    const { settings } = await open();
    const defaults = settings.appSettings();

    settings.adoptLanguage(Language.ITALIAN);
    expect(settings.appSettings()).toStrictEqual({ ...defaults, language: Language.ITALIAN });
    settings.adoptLanguage(Language.ENGLISH);
    expect(settings.appSettings().language).toBe(Language.ITALIAN);
    expect(() => settings.adoptLanguage(3 as never)).toThrow(expect.objectContaining(invalid));
    settings.saveAppSettings({ ...defaults, language: Language.ENGLISH });
    const reopened = await reopen();

    reopened.settings.adoptLanguage(Language.ITALIAN);
    expect(reopened.settings.appSettings()).toStrictEqual(defaults);
  });
});
