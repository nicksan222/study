import { describe, expect, test } from 'vite-plus/test';

import type { Fetch } from '#core/http';
import { accountProviders, inferenceKeyProviders } from '#settings/api';

import { modelStrategies } from './model-strategies.ts';

type StrategyId = keyof typeof modelStrategies;

function answering(body: unknown, status = 200) {
  const requests: Request[] = [];
  const request: Fetch = async (input, init) => {
    requests.push(new Request(input, init));

    return Response.json(typeof body === 'function' ? body(requests.length) : body, { status });
  };

  return { requests, access: { key: 'secret', request, signal: new AbortController().signal } };
}

const ids = Object.keys({ ...inferenceKeyProviders, ...accountProviders }) as StrategyId[];

const plain = [
  'deepseek',
  'groq',
  'xai',
  'together',
  'cerebras',
  'nvidia',
  'alibaba'
] satisfies StrategyId[];

describe('model strategies', () => {
  test.each(ids)('%s names its models after itself, as the runner expects', async (id) => {
    const { access } = answering({});
    const model = await modelStrategies[id].languageModel('some-model', access);

    expect(model).toMatchObject({ modelId: 'some-model' });
    expect(typeof model === 'object' && model.provider.split('.')[0]).toBe(id);
  });

  test.each(ids)('%s sends the key only to its own host over HTTPS', async (id) => {
    const { access, requests } = answering({ data: [], models: [] });

    await modelStrategies[id].availableModels(access);

    expect(requests).toHaveLength(1);
    const { url, headers } = requests[0]!;

    expect(url).toMatch(/^https:/);
    expect(url).not.toContain('secret');
    expect([...headers.values()].some((value) => value.includes('secret'))).toBe(true);
  });

  test.each(ids)('%s reports a refused key as an auth failure', async (id) => {
    await expect(
      modelStrategies[id].availableModels(answering({}, 401).access)
    ).rejects.toMatchObject({ kind: 'auth' });
  });

  test.each([
    [429, 'rate_limited'],
    [503, 'transient']
  ])('status %i is reported as %s', async (status, kind) => {
    await expect(
      modelStrategies.groq.availableModels(answering({}, status).access)
    ).rejects.toMatchObject({ kind });
  });

  test.each(plain)('%s reads the common listing shape and skips broken entries', async (id) => {
    const { access } = answering({ data: [{ id: 'one' }, { name: 'no id' }, { id: 'two' }] });
    const models = await modelStrategies[id].availableModels(access);

    expect(models.map((model) => model.id)).toEqual(['one', 'two']);
  });

  test('anthropic follows its pages', async () => {
    const { access, requests } = answering((page: number) =>
      page === 1
        ? {
            data: [
              { id: 'claude-a', display_name: 'Claude A', created_at: '2026-05-06T00:00:00Z' }
            ],
            has_more: true,
            last_id: 'claude-a'
          }
        : { data: [{ id: 'claude-b' }], has_more: false }
    );

    expect(await modelStrategies.anthropic.availableModels(access)).toEqual([
      { id: 'claude-a', name: 'Claude A', released: '2026-05-06' },
      { id: 'claude-b' }
    ]);
    expect(new URL(requests[1]!.url).searchParams.get('after_id')).toBe('claude-a');
  });

  test('google keeps models that generate content and drops the resource prefix', async () => {
    const { access } = answering({
      models: [
        {
          name: 'models/gemini-x',
          displayName: 'Gemini X',
          supportedGenerationMethods: ['generateContent']
        },
        { name: 'models/embedder', supportedGenerationMethods: ['embedContent'] }
      ]
    });

    expect(await modelStrategies.google.availableModels(access)).toEqual([
      { id: 'gemini-x', name: 'Gemini X' }
    ]);
  });

  test('hugging face picks the cheapest host that can do the work', async () => {
    const host = (provider: string, output: number, capable = true) => ({
      provider,
      status: 'live',
      supports_tools: capable,
      supports_structured_output: capable,
      pricing: { input: 1, output }
    });
    const { access } = answering({
      data: [
        { id: 'org/a', providers: [host('cheap', 1, false), host('dear', 9), host('fair', 3)] },
        { id: 'org/b', providers: [host('cheap', 1, false)] }
      ]
    });

    expect(await modelStrategies.huggingface.availableModels(access)).toEqual([
      { id: 'org/a:fair', name: 'a', price: { input: 1, output: 3 } }
    ]);
  });

  test('openrouter prices are per million tokens and unsuitable models are left out', async () => {
    const entry = (id: string, supported_parameters: string[], completion = '0.000002') => ({
      id,
      name: `Maker: ${id}`,
      architecture: { output_modalities: ['text'] },
      supported_parameters,
      pricing: { prompt: '0.0000005', completion }
    });
    const capable = ['tools', 'structured_outputs'];
    const { access } = answering({
      data: [entry('a', capable), entry('b', ['tools']), entry('auto', capable, '-1')]
    });

    expect(await modelStrategies.openrouter.availableModels(access)).toEqual([
      { id: 'a', name: 'a', price: { input: 0.5, output: 2 } },
      { id: 'auto', name: 'auto' }
    ]);
  });
});
