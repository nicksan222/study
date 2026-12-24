import { Test } from '@nestjs/testing';
import { expect, test } from 'vite-plus/test';

import type { AiCredentials, AiPreferences } from '../ai.tokens.ts';
import { ModelPolicyService } from '../model-policy.service.ts';
import { modelProviders, signedInModel } from './model-providers.ts';

const credentials = {
  account: async () => ({
    modelGrant: { provider: 'huggingface', accessToken: 'token', expiresAt: null }
  })
} as unknown as AiCredentials;

async function run(tier: 'smart' | undefined, saved: string | undefined) {
  const module = await Test.createTestingModule({ providers: [ModelPolicyService] }).compile();

  return signedInModel(tier, {
    credentials,
    preferences: { accountModel: async () => saved } as unknown as AiPreferences,
    policy: module.get(ModelPolicyService),
    request: async () => Response.json({}),
    now: () => 0
  });
}

test.each([
  ['the model saved for the task', 'smart', 'maker/chosen', 'maker/chosen'],
  ['the account model without a choice', 'smart', undefined, modelProviders.huggingface.model],
  [
    'the account model outside any task',
    undefined,
    'maker/chosen',
    modelProviders.huggingface.model
  ]
] as const)('a signed-in account runs %s', async (_name, tier, saved, expected) => {
  expect(await run(tier, saved)).toMatchObject({ modelId: expected });
});
