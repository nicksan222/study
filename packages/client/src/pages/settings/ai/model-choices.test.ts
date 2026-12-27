import { LlmModel } from '@study/server/api';
import { describe, expect, test } from 'vite-plus/test';

import { modelBrand, providerBrand } from './model-brands.ts';
import { choiceSetup, currentChoice, modelChoices, visibleChoices } from './model-choices.ts';
import type { ProviderModels } from './use-available-models.ts';

const openRouter: ProviderModels = {
  id: 'openrouter-signin',
  name: 'OpenRouter',
  models: [
    { id: 'anthropic/claude-opus-5.5', name: 'Anthropic: Claude Opus 5.5' },
    { id: 'tiny-lab/spark-1', name: 'Tiny Lab: Spark 1' }
  ],
  defaultModel: 'tiny-lab/spark-1',
  loading: false,
  failed: false,
  retry: () => {}
};

const data = (provider?: 'openrouter-signin' | 'huggingface') => ({
  status: { signedIn: provider !== undefined, email: null, sharing: false, provider },
  providers: [],
  settings: {
    tiny: { provider: 1 as const },
    medium: { provider: 'huggingface' as const, model: 'org/model:host' },
    smart: { provider: 'openrouter-signin' as const, model: 'anthropic/claude-opus-5.5' }
  }
});

describe('model brands', () => {
  test.each([
    ['anthropic/claude-opus-5.5', 'claude', 'Anthropic'],
    ['meta-llama/Llama-4:groq', 'meta', 'Meta'],
    ['gpt-6-luna', 'openai', 'OpenAI']
  ])('%s carries the mark of its maker', (id, brand, maker) => {
    expect(modelBrand(id, providerBrand('openrouter', 'OpenRouter'))).toEqual({ brand, maker });
  });
});

describe('model choices', () => {
  test('separate the maker OpenRouter puts in front of a name', () => {
    expect(modelChoices([openRouter]).map(({ model, brand }) => [model.name, brand.maker])).toEqual(
      [
        ['Claude Opus 5.5', 'Anthropic'],
        ['Spark 1', 'Tiny Lab']
      ]
    );
  });

  test('match on name, maker, provider and id', () => {
    const found = (search: string) =>
      visibleChoices([openRouter], { tier: 'smart', search }, {}).map(({ model }) => model.name);

    for (const search of ['opus', 'ANTHROPIC', 'openrouter claude', 'claude-opus-5.5'])
      expect(found(search)).toEqual(['Claude Opus 5.5']);

    expect(found('gemini')).toEqual([]);
  });

  test('put the recommended model first and keep to the chosen provider', () => {
    const other: ProviderModels = { ...openRouter, id: 'groq', name: 'Groq' };
    const choices = visibleChoices(
      [openRouter, other],
      { tier: 'smart', provider: 'groq', search: '' },
      { recommendations: [{ tier: 'smart', provider: 'groq', model: 'tiny-lab/spark-1' }] }
    );

    expect(
      choices.map(({ provider, model, recommended }) => [provider.id, model.id, recommended])
    ).toEqual([
      ['groq', 'tiny-lab/spark-1', true],
      ['groq', 'anthropic/claude-opus-5.5', false]
    ]);
  });

  test('save the provider with its model', () => {
    expect(choiceSetup(modelChoices([openRouter])[0]!)).toEqual({
      provider: 'openrouter-signin',
      model: 'anthropic/claude-opus-5.5'
    });
  });

  test('a signed-in account decides the model unless one of its own was saved', () => {
    const current = data('openrouter-signin');

    expect(currentChoice(current, [openRouter], 'smart')?.model.name).toBe('Claude Opus 5.5');
    expect(currentChoice(current, [openRouter], 'medium')?.model.name).toBe('Spark 1');
  });

  test('a signed-out account keeps its saved model, named and marked', () => {
    expect(currentChoice(data(), [], 'medium')).toMatchObject({
      disconnected: true,
      provider: { name: 'Hugging Face' },
      model: { id: 'org/model:host' }
    });
  });

  test('a ChatGPT role is a choice only while ChatGPT is connected', () => {
    const role = { provider: 1 as const, model: LlmModel.SOL };
    const named = { provider: 1 as const, model: 'gpt-6-luna' };
    const current = { ...data(), settings: { ...data().settings, medium: role, smart: named } };

    expect(currentChoice(current, [], 'tiny')).toBeUndefined();
    expect(currentChoice(current, [], 'medium')).toBeUndefined();
    expect(currentChoice(current, [], 'smart')).toMatchObject({ disconnected: true });
  });
});
