import { Global, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';

import { AuthModule } from '#auth';
import { AdmissionService, ModelPolicyService, ChatGptCatalog, ChatGptSession } from '#core/ai';
import { BunAiModule } from '#core/ai/bun';
import { HttpFetch } from '#core/http';
import { ObservabilityModule } from '#core/observability';
import { SettingsModule } from '#settings';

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
  readonly apiCatalog?: Pick<ApiKeyCatalogStrategy, 'catalogs'>;
  readonly chatCatalog?: Pick<ChatGptCatalog, 'models'>;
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
    builder.overrideProvider(ApiKeyCatalogStrategy).useValue(options.apiCatalog);

  if (options.chatCatalog) builder.overrideProvider(ChatGptCatalog).useValue(options.chatCatalog);

  if (options.session) builder.overrideProvider(ChatGptSession).useValue(options.session);

  const module = await builder.compile();

  try {
    return await module.init();
  } catch (error) {
    await module.close();

    throw error;
  }
}
