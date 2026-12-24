import { Global, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';

import { AuthModule } from '#auth';
import { AdmissionService, ModelPolicyService, ChatGptCatalog, ChatGptSession } from '#core/ai';
import { BunAiModule } from '#core/ai/bun';
import { DatabaseService } from '#core/database';
import { HttpFetch } from '#core/http';
import type { Fetch } from '#core/http';
import { ObservabilityModule } from '#core/observability';
import { SettingsModule } from '#settings';

import { AuthRepository } from '../../src/auth/auth.repository.ts';
import { ApiKeyCatalogStrategy } from '../../src/settings/strategies/api-key-catalog.strategy.ts';
import { DatabaseTestingModule } from './database-testing.module.ts';

@Global()
@Module({
  imports: [ObservabilityModule],
  providers: [AdmissionService, HttpFetch, ModelPolicyService],
  exports: [ObservabilityModule, AdmissionService, HttpFetch, ModelPolicyService]
})
class SettingsDependencies {}

interface SettingsTestingOptions {
  readonly databasePath?: string;
  readonly apiCatalog?: Pick<ApiKeyCatalogStrategy, 'catalogs'> &
    Partial<Pick<ApiKeyCatalogStrategy, 'details'>>;
  readonly chatCatalog?: Pick<ChatGptCatalog, 'models'>;
  /** Answers every provider request the feature makes. */
  readonly fetch?: Fetch;
  readonly session?: Pick<ChatGptSession, 'accountKey'>;
}

/** The actual settings feature and its dependencies, initialized without an HTTP listener. */
export async function openSettingsModule(options: SettingsTestingOptions = {}) {
  const builder = Test.createTestingModule({
    imports: [
      DatabaseTestingModule.forRoot(options.databasePath),
      SettingsDependencies,
      BunAiModule,
      AuthModule,
      SettingsModule
    ]
  });

  if (options.apiCatalog)
    builder.overrideProvider(ApiKeyCatalogStrategy).useValue({
      details: async () => new Map(),
      ...options.apiCatalog
    });

  if (options.fetch) builder.overrideProvider(HttpFetch).useValue({ fetch: options.fetch });

  const { chatCatalog } = options;

  if (chatCatalog)
    builder.overrideProvider(ChatGptCatalog).useValue({
      models: () => chatCatalog.models(),
      availableModels: async () => (await chatCatalog.models()).map((id) => ({ id }))
    });

  if (options.session) builder.overrideProvider(ChatGptSession).useValue(options.session);

  const module = await builder.compile();

  try {
    return await module.init();
  } catch (error) {
    await module.close();

    throw error;
  }
}

/** Saves an account as the browser sign-in would, without contacting the provider. */
export async function signInAccount(module: TestingModule, provider: 'huggingface') {
  await module.get(DatabaseService).transaction([], (tx) =>
    module.get(AuthRepository).saveAccount(tx, {
      modelGrant: { provider, accessToken: 'token', expiresAt: null },
      subject: 'someone',
      clientId: 'client',
      refreshToken: null,
      sharing: true
    })
  );
}
