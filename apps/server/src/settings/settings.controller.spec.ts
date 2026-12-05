import type { TestingModule } from '@nestjs/testing';
import { LlmModel, LlmProvider } from '@study/contracts';
import { afterEach, beforeEach, describe, expect, test } from 'vite-plus/test';

import { openSettingsModule } from '../../test/testing/settings-testing.ts';
import { UsageService } from '../core/observability/usage.service.ts';
import { SettingsController } from './settings.controller.ts';

describe('SettingsController', () => {
  let module: TestingModule;
  let controller: SettingsController;

  beforeEach(async () => {
    module = await openSettingsModule();
    controller = module.get(SettingsController);
  });

  afterEach(() => module?.close());

  test('saves one model tier and leaves the other tiers intact', async () => {
    const before = controller.llmSettings();
    const setup = { provider: LlmProvider.CHAT_GPT, model: LlmModel.SOL };

    await controller.saveModelTier({ tier: 'tiny', setup });

    expect(controller.llmSettings()).toEqual({ ...before, tiny: setup });
  });

  test('reports usage scoped to the requested provider', () => {
    const usage = module.get(UsageService);

    usage.record({
      provider: 'chatgpt',
      agent: 'tutor',
      model: 'gpt-6-luna',
      runId: 'first-run',
      usage: { inputTokens: 25, outputTokens: 4 }
    });
    usage.record({
      provider: 'anthropic',
      agent: 'tutor',
      model: 'claude-haiku-5',
      runId: 'second-run',
      usage: { inputTokens: 300, outputTokens: 50 }
    });

    expect(controller.usage({ days: 1, provider: 'chatgpt' })).toMatchObject({
      totals: { requests: 1, runs: 1, input: 25, output: 4 },
      models: [{ key: 'gpt-6-luna', provider: 'chatgpt' }]
    });
  });
});
