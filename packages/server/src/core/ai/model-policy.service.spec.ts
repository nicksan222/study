import { Test } from '@nestjs/testing';
import { expect, onTestFinished, test } from 'vite-plus/test';

import { ModelPolicyModule, ModelPolicyService } from './model-policy.service.ts';

test('rejects blocked names even when the primary model identifier is allowed', async () => {
  const module = await Test.createTestingModule({ imports: [ModelPolicyModule] }).compile();

  onTestFinished(() => module.close());
  const policy = module.get(ModelPolicyService);

  expect(policy.allows('gpt-6-sol', undefined)).toBe(true);
  expect(policy.allows('gpt-6-sol', 'GPT ASTRA Premium')).toBe(false);
  expect(() => policy.require('gpt-6-sol', 'openrouter/auto')).toThrow(
    expect.objectContaining({ kind: 'unsupported' })
  );
});
