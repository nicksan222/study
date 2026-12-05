import { Global, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';

import { AuthModule } from '../../src/auth/auth.module.ts';
import { AdmissionService } from '../../src/core/ai/admission.service.ts';
import { ModelPolicyService } from '../../src/core/ai/model-policy.service.ts';
import { ChatGptCatalog } from '../../src/core/ai/providers/chatgpt/chatgpt-catalog.service.ts';
import { ChatGptSession } from '../../src/core/ai/providers/chatgpt/chatgpt-session.service.ts';
import { ChatGptModule } from '../../src/core/ai/providers/chatgpt/chatgpt.module.ts';
import { HttpFetch } from '../../src/core/http/http-fetch.service.ts';
import { ObservabilityModule } from '../../src/core/observability/observability.module.ts';
import { SettingsModule } from '../../src/settings/settings.module.ts';
import { ApiKeyCatalogStrategy } from '../../src/settings/strategies/api-key-catalog.strategy.ts';
import { DatabaseTestingModule } from './database-testing.module.ts';

export {
  removeDatabase,
  temporaryDatabase
} from '../../src/core/workflows/testing/database-files.ts';

@Global()
@Module({
  imports: [ChatGptModule, ObservabilityModule],
  providers: [AdmissionService, HttpFetch, ModelPolicyService],
  exports: [ChatGptModule, ObservabilityModule, AdmissionService, HttpFetch, ModelPolicyService]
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
