import { Global, Module } from '@nestjs/common';

import { AuthAccountModule } from '../auth/auth.module.ts';
import { AI_PREFERENCES } from '../core/ai/ai.tokens.ts';
import { ModelSelectionService } from './model-selection.service.ts';
import { ModelSettingsService } from './model-settings.service.ts';
import { SettingsController } from './settings.controller.ts';
import { SettingsRepository } from './settings.repository.ts';
import { SettingsService } from './settings.service.ts';
import { ApiKeyCatalogStrategy } from './strategies/api-key-catalog.strategy.ts';
import { AssistantSettingsTools } from './tools/assistant-settings.tool.ts';

/** Global so model work everywhere reads the user's choices through `AI_PREFERENCES`. */
@Global()
@Module({
  imports: [AuthAccountModule],
  controllers: [SettingsController],
  providers: [
    SettingsService,
    ModelSettingsService,
    ModelSelectionService,
    SettingsRepository,
    ApiKeyCatalogStrategy,
    AssistantSettingsTools,
    { provide: AI_PREFERENCES, useExisting: SettingsService }
  ],
  exports: [SettingsService, AI_PREFERENCES]
})
export class SettingsModule {}

export { AssistantSettingsTools };
