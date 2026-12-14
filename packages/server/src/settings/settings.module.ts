import { Global, Module } from '@nestjs/common';

import { AI_PREFERENCES } from '#core/ai';
import { ChatGptModule } from '#core/ai/providers/chatgpt/chatgpt.module';

import { AuthAccountModule } from '../auth/auth.module.ts';
import { ModelSelectionService } from './model-selection.service.ts';
import { ModelSettingsService } from './model-settings.service.ts';
import { SettingsController } from './settings.controller.ts';
import { SettingsRepository } from './settings.repository.ts';
import { SettingsService } from './settings.service.ts';
import { ApiKeyCatalogStrategy } from './strategies/api-key-catalog.strategy.ts';
import { DatabaseProvisioningStrategy } from './strategies/database-provisioning.strategy.ts';
import { TursoProvisioningStrategy } from './strategies/turso-provisioning.strategy.ts';
import { ThemesModule } from './themes/themes.module.ts';
import { AssistantThemesTools } from './themes/tools/assistant-themes.tool.ts';
import { AssistantSettingsTools } from './tools/assistant-settings.tool.ts';

/** Global so model work everywhere reads the user's choices through `AI_PREFERENCES`. */
@Global()
@Module({
  imports: [AuthAccountModule, ChatGptModule, ThemesModule],
  controllers: [SettingsController],
  providers: [
    SettingsService,
    ModelSettingsService,
    ModelSelectionService,
    SettingsRepository,
    ApiKeyCatalogStrategy,
    { provide: DatabaseProvisioningStrategy, useClass: TursoProvisioningStrategy },
    AssistantSettingsTools,
    { provide: AI_PREFERENCES, useExisting: SettingsService }
  ],
  exports: [SettingsService, AI_PREFERENCES]
})
export class SettingsModule {}

export { AssistantSettingsTools, AssistantThemesTools };
