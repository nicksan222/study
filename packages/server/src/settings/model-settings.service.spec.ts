import type { TestingModule } from '@nestjs/testing';
import { afterEach, describe, expect, test } from 'vite-plus/test';

import { StudyError } from '#api/errors';
import { AuthService } from '#auth';
import { removeDatabase, temporaryDatabase } from '#test/database-files';
import { openSettingsModule } from '#test/settings-testing';

import { LlmModel, LlmProvider } from './entities/llm-settings.entity.ts';
import { ModelSettingsService } from './model-settings.service.ts';
import type { ProviderCatalog } from './strategies/api-key-catalog.strategy.ts';

let module: TestingModule | undefined;

let databasePath: string | undefined;

const invalid = { kind: 'invalid_input' };

afterEach(async () => {
  await close();

  if (databasePath) await removeDatabase(databasePath);

  databasePath = undefined;
});

/** Catalogs the tests control; credentials and persisted preferences use the real providers. */
class Catalogs {
  api: Record<string, { models: string[]; suggestions?: Record<string, string> }> = {};
  chat: string[] = [];
  account: string | undefined;
  /** What every key provider lists live. */
  listed: string[] = [];
  chatModels = () => Promise.resolve(this.chat);

  readonly apiCatalog = {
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
  };

  readonly chatCatalog = { models: () => this.chatModels() };

  readonly session = { accountKey: () => Promise.resolve(this.account) };
}

async function open({ apiCatalog, chatCatalog, session, listed }: Catalogs) {
  module = await openSettingsModule({
    databasePath,
    apiCatalog,
    chatCatalog,
    session,
    fetch: async () => Response.json({ data: listed.map((id) => ({ id })) })
  });

  return module.get(ModelSettingsService);
}

async function close() {
  const closing = module;

  module = undefined;
  await closing?.close();
}

describe('ModelSettingsService', () => {
  test('refresh keeps a successful catalog when another provider fails', async () => {
    const catalogs = new Catalogs();

    catalogs.account = 'account';
    catalogs.api = { anthropic: { models: ['claude-sonnet-5-5'] } };
    catalogs.chatModels = () => Promise.reject(new StudyError('transient', 'Catalog unavailable'));
    const settings = await open(catalogs);

    await expect(settings.refreshModelCatalog()).resolves.toStrictEqual({
      apiAvailable: true,
      chatAvailable: false
    });
    expect((await settings.modelCatalog()).models).toStrictEqual({
      anthropic: ['claude-sonnet-5-5']
    });
  });

  test('a waiting refresh runs after an unexpected failure releases the slot', async () => {
    const catalogs = new Catalogs();
    const entered = Promise.withResolvers<void>();
    const firstCatalog = Promise.withResolvers<string[]>();
    const failure = new Error('Unexpected refresh failure');
    let calls = 0;

    catalogs.account = 'account';
    catalogs.chatModels = () => {
      calls++;

      if (calls === 1) {
        entered.resolve();

        return firstCatalog.promise;
      }

      return Promise.resolve(['gpt-6.1-sol']);
    };
    const settings = await open(catalogs);
    const first = settings.refreshModelCatalog().catch((error: unknown) => error);

    await entered.promise;
    const second = settings.refreshModelCatalog();

    try {
      await new Promise<void>(queueMicrotask);
      expect(calls).toBe(1);
    } finally {
      firstCatalog.reject(failure);
    }

    expect(await first).toBe(failure);
    await expect(second).resolves.toStrictEqual({ apiAvailable: true, chatAvailable: true });
    expect((await settings.modelCatalog()).models[String(LlmProvider.CHAT_GPT)]).toStrictEqual([
      'gpt-6.1-sol'
    ]);
  });

  test('refresh discards models returned after switching accounts', async () => {
    const catalogs = new Catalogs();

    catalogs.account = 'account-1';
    const models = await open(catalogs);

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
    const settings = await open(catalogs);
    const selection = {
      tiny: { provider: 'deepseek' },
      medium: { provider: 'anthropic', model: 'claude-sonnet-5-5' },
      smart: { provider: LlmProvider.CHAT_GPT }
    };

    await module?.get(AuthService).saveApiKey({ provider: 'anthropic', apiKey: 'key' });
    catalogs.api = { anthropic: { models: ['claude-sonnet-5-5'] } };
    expect(await settings.refreshModelCatalog()).toStrictEqual({
      apiAvailable: true,
      chatAvailable: true
    });
    await settings.saveLlmSettings(selection);
    expect(await settings.llmSettings()).toStrictEqual(selection);
    await expect(settings.model('tiny')).rejects.toThrow(
      expect.objectContaining({ kind: 'config' })
    );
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
    catalogs.api = { anthropic: { models: [] } };
    await settings.refreshModelCatalog();
    await settings.saveLlmSettings(selection);
    await expect(
      settings.saveModelTier({ tier: 'smart', setup: selection.medium })
    ).rejects.toMatchObject(invalid);
    expect(await settings.llmSettings()).toStrictEqual(selection);
  });

  test('a model only the live listing names can be saved, for connected providers', async () => {
    const catalogs = new Catalogs();
    const setup = { provider: 'groq', model: 'openai/gpt-oss-240b' };

    catalogs.listed = [setup.model];
    const settings = await open(catalogs);

    await expect(settings.saveModelTier({ tier: 'smart', setup })).rejects.toMatchObject({
      kind: 'auth'
    });
    await module?.get(AuthService).saveApiKey({ provider: 'groq', apiKey: 'groq-key' });
    await settings.saveModelTier({ tier: 'smart', setup });
    expect(await settings.selectedKey('smart')).toMatchObject({ provider: 'groq' });
    await expect(
      settings.saveModelTier({ tier: 'smart', setup: { ...setup, model: 'not-listed' } })
    ).rejects.toMatchObject(invalid);
  });

  test('a refresh keeps the selection pinned and applies only the current recommendation', async () => {
    const catalogs = new Catalogs();

    databasePath = temporaryDatabase();
    let settings = await open(catalogs);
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
      ...(await settings.llmSettings()),
      smart: { provider: LlmProvider.CHAT_GPT, model: LlmModel.LUNA }
    });
    await refresh(notice.model);
    expect(await settings.model('medium')).toMatchObject({ modelId: notice.previousModel });
    expect(await settings.modelUpdates()).toEqual([notice]);
    await settings.dismissModelUpdate(notice);
    await close();
    settings = await open(catalogs);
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
    expect(await settings.model('medium')).toMatchObject({ modelId: accepted.model });
    expect(await settings.modelUpdates()).toEqual([]);
  });

  test('a newly discovered tier recommendation persists without changing the selection', async () => {
    const catalogs = new Catalogs();
    const settings = await open(catalogs);
    const previousModel = 'haiku-current';
    const model = 'new-claude-model';

    catalogs.api = { anthropic: { models: [previousModel] } };
    await settings.refreshModelCatalog();
    await settings.saveLlmSettings({
      ...(await settings.llmSettings()),
      tiny: { provider: 'anthropic', model: previousModel }
    });
    catalogs.api = { anthropic: { models: [model, previousModel], suggestions: { tiny: model } } };
    await settings.refreshModelCatalog();
    await settings.refreshModelCatalog();
    expect(await settings.modelUpdates()).toEqual([
      { provider: 'anthropic', tier: 'tiny', model, previousModel }
    ]);
    expect((await settings.llmSettings()).tiny.model).toBe(previousModel);
  });
});
