import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { afterEach, expect, test } from 'vite-plus/test';

import { ModelPolicyService } from '#core/ai';
import { Clock } from '#core/clock';
import { HttpFetch } from '#core/http';

import { ApiKeyCatalogStrategy } from './api-key-catalog.strategy.ts';

let module: TestingModule;

afterEach(() => module?.close());

async function strategy(response: Response) {
  module = await Test.createTestingModule({
    providers: [ApiKeyCatalogStrategy, Clock, HttpFetch, ModelPolicyService]
  })
    .overrideProvider(HttpFetch)
    .useValue({ fetch: () => Promise.resolve(response) })
    .compile();

  return module.get(ApiKeyCatalogStrategy);
}

function model(id: string, releaseDate: string, fields: Record<string, unknown> = {}) {
  return {
    id,
    name: id,
    family: 'qwen3',
    release_date: releaseDate,
    tool_call: true,
    structured_output: true,
    modalities: { output: ['text'] },
    cost: { output: 1 },
    ...fields
  };
}

test('resolves provider aliases and offers only allowed text models with tools', async () => {
  const catalog = await strategy(
    Response.json({
      togetherai: {
        models: {
          latest: model('qwen3-72b', '2026-04-04'),
          smaller: model('qwen3-7b', '2026-03-10'),
          unavailable: model('vendor/alias', '2026-05-01', { canonical_model_id: 'vendor/astra' }),
          noTools: model('plain-chat', '2026-05-01', { tool_call: false }),
          audio: model('voice', '2026-08-01', { modalities: { output: ['audio'] } }),
          broken: { id: 'missing-fields' }
        }
      }
    })
  );

  const providers = new Map(await catalog.catalogs(['together', 'fireworks']));

  expect([...providers.keys()]).toEqual(['together']);
  expect(providers.get('together')?.models).toEqual(['qwen3-72b', 'qwen3-7b']);
  expect(providers.get('together')?.identities).toContainEqual(
    expect.objectContaining({ id: 'vendor/alias', canonical: 'vendor/astra' })
  );
});

test('recommends a matching successor to a selected model missing from the catalog', async () => {
  const catalog = await strategy(
    Response.json({
      togetherai: {
        models: {
          same: model('qwen3-72b', '2026-03-20'),
          smaller: model('qwen3-7b', '2026-04-01')
        }
      }
    })
  );

  const result = new Map(await catalog.catalogs(['together'])).get('together');

  expect(
    result?.recommend('qwen2-72b', 'tiny', [
      { id: 'qwen2-72b', canonical: 'qwen2-72b', family: 'qwen2', releaseDate: '2025-03-20' }
    ])
  ).toBe('qwen3-72b');
});

test('surfaces invalid catalog data as a transient provider failure', async () => {
  const catalog = await strategy(Response.json({ togetherai: { models: 42 } }));

  await expect(catalog.catalogs(['together'])).rejects.toMatchObject({
    kind: 'transient',
    message: 'Invalid model catalog',
    cause: expect.objectContaining({ issues: expect.any(Array) })
  });
});

test('describes models it would not recommend, and says which cannot do the work', async () => {
  const catalog = await strategy(
    Response.json({
      groq: {
        models: {
          sparse: { id: 'sparse', name: 'Sparse' },
          noTools: model('no-tools', '2026-05-01', {
            tool_call: false,
            cost: { input: 1, output: 2 }
          })
        }
      }
    })
  );
  const details = await catalog.details('groq');

  expect(details.get('sparse')).toMatchObject({ name: 'Sparse', suitable: true });
  expect(details.get('no-tools')).toEqual({
    name: 'no-tools',
    released: '2026-05-01',
    price: { input: 1, output: 2 },
    suitable: false
  });
  expect((await catalog.details('together')).size).toBe(0);
});
