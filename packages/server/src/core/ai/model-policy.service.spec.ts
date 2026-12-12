import { Test } from '@nestjs/testing';
import { expect, onTestFinished, test } from 'vite-plus/test';

import { ModelPolicyService } from './model-policy.service.ts';
import { requireAllowedAiModel } from './model-policy.ts';

test('rejects blocked names even when the primary model identifier is allowed', async () => {
  const module = await Test.createTestingModule({ providers: [ModelPolicyService] }).compile();

  onTestFinished(() => module.close());
  const policy = module.get(ModelPolicyService);

  expect(policy.allows('gpt-6-sol', undefined)).toBe(true);
  expect(policy.allows('gpt-6-sol', 'GPT ASTRA Premium')).toBe(false);
  expect(() => requireAllowedAiModel('gpt-6-sol', 'openrouter/auto')).toThrow(
    expect.objectContaining({ kind: 'unsupported' })
  );
});
