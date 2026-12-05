import {
  Appearance,
  defaultAgentRules,
  defaultQuizSettings,
  defaultWorkspacePreferences,
  Language,
  LlmModel,
  LlmProvider
} from '@study/contracts';
import { afterEach, describe, expect, test } from 'vite-plus/test';

import { createTestApp } from '../../test/testing/create-test-app.ts';
import type { TestApp, TestAppOptions } from '../../test/testing/create-test-app.ts';
import { AdmissionService } from '../core/ai/admission.service.ts';
import { ChatGptCatalog } from '../core/ai/providers/chatgpt/chatgpt-catalog.service.ts';
import { ChatGptSession } from '../core/ai/providers/chatgpt/chatgpt-session.service.ts';
import { DatabaseService } from '../core/database/database.service.ts';
import { sql } from '../core/database/index.ts';
import { ModelSettingsService } from './model-settings.service.ts';
import { SettingsService } from './settings.service.ts';
import { ApiKeyCatalogStrategy } from './strategies/api-key-catalog.strategy.ts';
import type { ProviderCatalog } from './strategies/api-key-catalog.strategy.ts';

const apps: TestApp[] = [];

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

const invalid = { kind: 'invalid_input' };

/** Catalogs the tests control; nothing reaches a provider. */
class Catalogs {
  api: Record<string, { models: string[]; suggestions?: Record<string, string> }> = {};
  chat: string[] = [];
  account: string | undefined;
  chatModels = () => Promise.resolve(this.chat);

  overrides(): TestAppOptions['overrides'] {
    return [
      {
        provide: ApiKeyCatalogStrategy,
        useValue: {
          catalogs: (providers: readonly string[]) =>
            Promise.resolve(
              providers.flatMap((provider): [string, ProviderCatalog][] => {
                const entry = this.api[provider];

                return entry
                  ? [
                      [
                        provider,
                        {
                          models: entry.models,
                          identities: [],
                          recommend: (id, tier) =>
                            id === undefined ? entry.suggestions?.[tier] : undefined
                        }
                      ]
                    ]
                  : [];
              })
            )
        }
      },
      { provide: ChatGptCatalog, useValue: { models: () => this.chatModels() } },
      {
        provide: ChatGptSession,
        useValue: { accountKey: () => Promise.resolve(this.account) }
      }
    ];
  }
}

async function open(catalogs = new Catalogs()) {
  const app = await createTestApp({ overrides: catalogs.overrides() });

  apps.push(app);

  return {
    app,
    models: app.get(ModelSettingsService),
    settings: app.get(SettingsService),
    database: app.get(DatabaseService)
  };
}

function run(app: TestApp, statement: ReturnType<typeof sql>) {
  app.get(DatabaseService).transaction([], (tx) => tx.orm.run(statement));
}

describe('SettingsService', () => {
  test('defaults, updates, model selection and rollback', async () => {
    const { app, settings, models } = await open();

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
    expect(settings.model('tiny')).toStrictEqual({ provider: 1, modelId: 'gpt-6-luna' });
    expect(settings.model('medium')).toStrictEqual({ provider: 1, modelId: 'gpt-6.1-sol' });
    expect(settings.model('smart')).toStrictEqual({ provider: 1, modelId: 'gpt-6.1-sol' });
    const preferences = {
      language: Language.ITALIAN,
      appearance: Appearance.LIGHT,
      zoomPercent: 125,
      onboarded: true
    };

    settings.saveAppSettings(preferences);
    expect(settings.appSettings()).toStrictEqual(preferences);
    expect(await settings.language()).toBe(Language.ITALIAN);
    expect(app.get(DatabaseService).read((tx) => settings.appLanguage(tx))).toBe('italian');
    settings.saveAppSettings({ ...preferences, appearance: Appearance.SYSTEM });
    expect(settings.appSettings().appearance).toBe(Appearance.SYSTEM);
    settings.saveAppSettings(preferences);
    const llm = {
      tiny: { provider: LlmProvider.CHAT_GPT, model: LlmModel.ASTRA },
      medium: { provider: LlmProvider.CHAT_GPT },
      smart: { provider: LlmProvider.CHAT_GPT }
    };

    await models.saveLlmSettings(llm);
    expect(models.llmSettings()).toStrictEqual({
      ...llm,
      tiny: { provider: LlmProvider.CHAT_GPT, model: LlmModel.SOL }
    });
    expect(settings.model('tiny')).toStrictEqual({ provider: 1, modelId: 'gpt-6.1-sol' });
    expect(await settings.modelFor('tiny')).toBe('gpt-6.1-sol');
    run(
      app,
      sql`UPDATE preferences SET value = ${JSON.stringify(LlmModel.ASTRA)} WHERE scope = 'llm' AND key = 'tiny'`
    );
    expect(models.llmSettings().tiny.model).toBe(LlmModel.SOL);
    settings.saveMaterialSettings({ sift: false });
    settings.saveReviewSettings({ newCardsPerDay: 42 });
    expect(settings.materialSettings()).toStrictEqual({ sift: false });
    expect(settings.reviewSettings()).toStrictEqual({ newCardsPerDay: 42 });
    expect(() => settings.saveAppSettings({ ...preferences, zoomPercent: 10 })).toThrow(
      expect.objectContaining(invalid)
    );
    run(
      app,
      sql`CREATE TRIGGER reject_app BEFORE INSERT ON preferences WHEN NEW.scope = 'app' BEGIN SELECT RAISE(ABORT, 'rejected'); END`
    );
    expect(() => settings.saveAppSettings({ ...preferences, zoomPercent: 150 })).toThrow();
    expect(settings.appSettings()).toStrictEqual(preferences);
  });

  test('appearance controls persist bounded preferences independently of app settings', async () => {
    const { app, settings } = await open();

    run(
      app,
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
    const { app, settings } = await open();
    const saved = { maxConcurrentAi: 8, maxQueuedAi: 0 };

    expect(settings.concurrencySettings()).toStrictEqual({ maxConcurrentAi: 2, maxQueuedAi: 16 });
    await settings.saveConcurrencySettings(saved);
    expect(settings.concurrencySettings()).toStrictEqual(saved);
    expect(app.get(AdmissionService).limits).toStrictEqual(saved);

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
      app,
      sql`CREATE TRIGGER reject_limits BEFORE INSERT ON preferences WHEN NEW.scope = 'concurrency' BEGIN SELECT RAISE(ABORT, 'rejected'); END`
    );
    expect(() =>
      settings.saveConcurrencySettings({ maxConcurrentAi: 1, maxQueuedAi: 1 })
    ).toThrow();
    expect(app.get(AdmissionService).limits).toStrictEqual(saved);
    const reopened = await app.reopen();

    apps.push(reopened);
    expect(reopened.get(AdmissionService).limits).toStrictEqual(saved);
  });

  test('workspace preferences merge new defaults and reject invalid updates', async () => {
    const { app, settings, database } = await open();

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
      app,
      sql`DELETE FROM preferences WHERE scope = 'workspace' AND key IN ('spellcheck', 'sidebarCompactNavigation')`
    );
    expect(settings.workspacePreferences()).toStrictEqual({
      ...saved,
      spellcheck: true,
      sidebarCompactNavigation: false
    });
    run(
      app,
      sql`UPDATE preferences SET value = '999' WHERE scope = 'workspace' AND key = 'editorFontSize'`
    );
    expect(settings.workspacePreferences()).toStrictEqual(defaultWorkspacePreferences);
  });

  test('agent rules merge missing fields and reject oversized updates', async () => {
    const { app, settings } = await open();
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
    run(app, sql`DELETE FROM preferences WHERE scope = 'agent-rules' AND key = 'quizzes'`);
    expect(settings.agentRules()).toStrictEqual(rules);
  });

  test('voice preferences default to silence filtering and survive reopening', async () => {
    const { app, settings } = await open();
    const configured = { filterSilence: false, chunkSeconds: 10, denoise: true };

    expect(settings.voiceSettings()).toEqual({ filterSilence: true });
    settings.saveVoiceSettings({ filterSilence: false });
    settings.saveVoiceSettings({ chunkSeconds: 10 });
    settings.saveVoiceSettings({ denoise: true });
    expect(settings.voiceSettings()).toEqual(configured);
    const reopened = await app.reopen();

    apps.push(reopened);
    expect(reopened.get(SettingsService).voiceSettings()).toEqual(configured);
  });
});

describe('model catalog', () => {
  test('refresh discards models returned after switching accounts', async () => {
    const catalogs = new Catalogs();

    catalogs.account = 'account-1';
    const { models } = await open(catalogs);

    catalogs.chatModels = async () => {
      catalogs.account = 'account-2';

      return ['account-1-model'];
    };

    expect(await models.refreshModelCatalog()).toEqual({
      apiAvailable: true,
      chatAvailable: false
    });
    expect((await models.modelCatalog()).models).toEqual({});
    catalogs.chat = ['account-2-model'];
    catalogs.chatModels = () => Promise.resolve(catalogs.chat);
    expect(await models.refreshModelCatalog()).toEqual({ apiAvailable: true, chatAvailable: true });
    expect((await models.modelCatalog()).models[String(LlmProvider.CHAT_GPT)]).toEqual(
      catalogs.chat
    );
  });

  test('discovered models round-trip and unpinned providers require an explicit choice', async () => {
    const catalogs = new Catalogs();
    const { models: settings } = await open(catalogs);
    const selection = {
      tiny: { provider: 'deepseek' },
      medium: { provider: 'anthropic', model: 'claude-sonnet-5-5' },
      smart: { provider: LlmProvider.CHAT_GPT }
    };

    catalogs.api = { anthropic: { models: ['claude-sonnet-5-5'] } };
    expect(await settings.refreshModelCatalog()).toStrictEqual({
      apiAvailable: true,
      chatAvailable: true
    });
    await settings.saveLlmSettings(selection);
    expect(settings.llmSettings()).toStrictEqual(selection);
    expect(() => settings.model('tiny')).toThrow(expect.objectContaining({ kind: 'config' }));
    expect(settings.model('medium')).toStrictEqual({
      provider: 'anthropic',
      modelId: 'claude-sonnet-5-5'
    });
    expect(settings.model('medium', LlmProvider.CHAT_GPT)).toStrictEqual({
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
    catalogs.api = { anthropic: { models: [] } };
    await settings.refreshModelCatalog();
    await settings.saveLlmSettings(selection);
    await expect(
      settings.saveModelTier({ tier: 'smart', setup: selection.medium })
    ).rejects.toMatchObject(invalid);
    expect(settings.llmSettings()).toStrictEqual(selection);
  });

  test('a refresh keeps the selection pinned and applies only the current recommendation', async () => {
    const catalogs = new Catalogs();
    let { app, models: settings } = await open(catalogs);
    const notice = {
      tier: 'medium',
      provider: LlmProvider.CHAT_GPT,
      previousModel: 'gpt-6.1-sol',
      model: 'gpt-6.2-sol'
    } as const;
    const refresh = (model: string) => {
      catalogs.chat = ['gpt-6-luna', notice.previousModel, model];

      return settings.refreshModelCatalog();
    };

    catalogs.account = 'account-1';
    await settings.saveLlmSettings({
      ...settings.llmSettings(),
      smart: { provider: LlmProvider.CHAT_GPT, model: LlmModel.LUNA }
    });
    await refresh(notice.model);
    expect(settings.model('medium')).toMatchObject({ modelId: notice.previousModel });
    expect(await settings.modelUpdates()).toEqual([notice]);
    await settings.dismissModelUpdate(notice);
    app = await app.reopen();
    apps.push(app);
    settings = app.get(ModelSettingsService);
    await refresh(notice.model);
    expect(await settings.modelUpdates()).toEqual([]);
    const latest = { ...notice, model: 'gpt-6.3-sol' };

    await refresh(latest.model);
    await expect(settings.applyModelUpdate(notice)).rejects.toMatchObject(invalid);
    expect(await settings.modelUpdates()).toEqual([latest]);
    catalogs.account = 'account-2';
    expect(await settings.modelUpdates()).toEqual([]);
    expect((await settings.modelCatalog()).models).toStrictEqual({});
    catalogs.account = 'account-1';
    const accepted = { ...latest, model: 'gpt-6.4-sol' };

    await refresh(accepted.model);
    await settings.applyModelUpdate(accepted);
    expect(settings.model('medium')).toMatchObject({ modelId: accepted.model });
    expect(await settings.modelUpdates()).toEqual([]);
  });

  test('a newly discovered tier recommendation persists without changing the selection', async () => {
    const catalogs = new Catalogs();
    const { models: settings } = await open(catalogs);
    const previousModel = 'haiku-current';
    const model = 'new-claude-model';

    catalogs.api = { anthropic: { models: [previousModel] } };
    await settings.refreshModelCatalog();
    await settings.saveLlmSettings({
      ...settings.llmSettings(),
      tiny: { provider: 'anthropic', model: previousModel }
    });
    catalogs.api = { anthropic: { models: [model, previousModel], suggestions: { tiny: model } } };
    await settings.refreshModelCatalog();
    await settings.refreshModelCatalog();
    expect(await settings.modelUpdates()).toEqual([
      { provider: 'anthropic', tier: 'tiny', model, previousModel }
    ]);
    expect(settings.llmSettings().tiny.model).toBe(previousModel);
  });
});

test('procedures expose typed settings and leave a failed save unapplied', async () => {
  const { app } = await open();
  const { client } = app;

  expect((await client.settings.usage({ days: 30 })).totals.requests).toBe(0);
  expect(await client.settings.agentRules({})).toStrictEqual(defaultAgentRules);
  await client.settings.saveReviewSettings({ newCardsPerDay: 33 });
  expect((await client.settings.reviewSettings({})).newCardsPerDay).toBe(33);
  await expect(client.settings.saveReviewSettings({ newCardsPerDay: -1 })).rejects.toMatchObject(
    invalid
  );
  run(
    app,
    sql`CREATE TRIGGER reject_review BEFORE INSERT ON preferences WHEN NEW.scope = 'review' BEGIN SELECT RAISE(ABORT, 'rejected'); END`
  );
  await expect(client.settings.saveReviewSettings({ newCardsPerDay: 44 })).rejects.toBeDefined();
  expect((await client.settings.reviewSettings({})).newCardsPerDay).toBe(33);
  expect((await client.settings.appSettings({})).zoomPercent).toBe(100);
});
