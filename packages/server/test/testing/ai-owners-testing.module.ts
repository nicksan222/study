import { Global, Module } from '@nestjs/common';

import { AI_CREDENTIALS, AI_PREFERENCES } from '../../src/core/ai/ai.tokens.ts';
import type { AiCredentials, AiPreferences } from '../../src/core/ai/ai.tokens.ts';
import { Language } from '../../src/settings/entities/app-settings.entity.ts';

/** Explicit account and settings providers for tests that isolate model work from those features. */
@Global()
@Module({
  providers: [
    {
      provide: AI_CREDENTIALS,
      useValue: {
        issuer: 'https://auth.example',
        account: async () => null,
        saveRefresh: async () => {
          throw new Error('Cannot refresh a signed-out test account');
        }
      } satisfies AiCredentials
    },
    {
      provide: AI_PREFERENCES,
      useValue: {
        selectedKey: async () => undefined,
        modelFor: async () => undefined,
        agentRule: async () => '',
        language: async () => Language.ENGLISH
      } satisfies AiPreferences
    }
  ],
  exports: [AI_CREDENTIALS, AI_PREFERENCES]
})
export class AiOwnersTestingModule {}
