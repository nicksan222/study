import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { chatGptModelIds, LlmModel, LlmProvider } from '@study/contracts';
import { afterEach, beforeEach, describe, expect, test } from 'vite-plus/test';

import { AuthService } from '../auth/auth.service.ts';
import { ModelPolicyService } from '../core/ai/model-policy.service.ts';
import { ModelSelectionService } from './model-selection.service.ts';

describe('ModelSelectionService', () => {
  const apiProvider = 'openrouter';
  const auth: Pick<AuthService, 'requireProvider'> = {
    requireProvider(id) {
      if (id !== apiProvider) throw new Error('Unregistered fixture provider');
    }
  };
  let module: TestingModule;
  let selection: ModelSelectionService;

  beforeEach(async () => {
    module = await Test.createTestingModule({
      providers: [
        ModelSelectionService,
        ModelPolicyService,
        { provide: AuthService, useValue: auth }
      ]
    }).compile();
    selection = module.get(ModelSelectionService);
  });

  afterEach(() => module?.close());

  test('restores legacy models, replaces retired ChatGPT choices, and clears disabled API choices', () => {
    expect(
      selection.restore({
        tiny: LlmModel.LUNA,
        medium: { provider: LlmProvider.CHAT_GPT, model: LlmModel.ASTRA },
        smart: { provider: apiProvider, model: 'openrouter/auto' }
      })
    ).toEqual({
      tiny: { provider: LlmProvider.CHAT_GPT, model: LlmModel.LUNA },
      medium: { provider: LlmProvider.CHAT_GPT, model: LlmModel.SOL },
      smart: { provider: apiProvider }
    });
  });

  test('uses the pinned API model unless the caller requires a ChatGPT model', () => {
    const settings = selection.restore({ tiny: { provider: apiProvider, model: 'vendor/pinned' } });

    expect(selection.select(settings, 'tiny')).toEqual({
      provider: apiProvider,
      modelId: 'vendor/pinned'
    });
    expect(selection.select(settings, 'tiny', LlmProvider.CHAT_GPT)).toEqual({
      provider: LlmProvider.CHAT_GPT,
      modelId: chatGptModelIds[LlmModel.LUNA]
    });
  });

  test('keeps an existing pin when it leaves the catalog and rejects a new unavailable choice', () => {
    const pinned = { provider: apiProvider, model: 'vendor/pinned' };
    const catalog = { [apiProvider]: ['vendor/current'] };

    expect(() => selection.validateChoice(pinned, pinned, catalog)).not.toThrow();
    expect(() =>
      selection.validateChoice({ provider: apiProvider, model: 'vendor/unlisted' }, pinned, catalog)
    ).toThrow(expect.objectContaining({ kind: 'invalid_input' }));
  });

  test('rejects a disabled model even when it remains pinned and appears in the catalog', () => {
    const disabled = { provider: apiProvider, model: 'openrouter/auto' };

    expect(() =>
      selection.validateChoice(disabled, disabled, { [apiProvider]: [disabled.model] })
    ).toThrow(expect.objectContaining({ kind: 'invalid_input' }));
  });
});
