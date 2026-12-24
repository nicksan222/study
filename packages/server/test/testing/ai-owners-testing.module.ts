import { Global, Module } from '@nestjs/common';

import { AI_CREDENTIALS, AI_PREFERENCES } from '#core/ai';
import type { AiCredentials, AiPreferences } from '#core/ai';
import { Language } from '#settings/api';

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
        accountModel: async () => undefined,
        agentRule: async () => '',
        language: async () => Language.ENGLISH
      } satisfies AiPreferences
    }
  ],
  exports: [AI_CREDENTIALS, AI_PREFERENCES]
})
export class AiOwnersTestingModule {}
