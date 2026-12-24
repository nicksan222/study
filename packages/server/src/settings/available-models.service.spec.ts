import type { TestingModule } from '@nestjs/testing';
import { afterEach, describe, expect, test } from 'vite-plus/test';

import { AuthService } from '#auth';
import type { Fetch } from '#core/http';
import { openSettingsModule, signInAccount } from '#test/settings-testing';

import { AvailableModelsService } from './available-models.service.ts';
import type { ModelDetails } from './strategies/api-key-catalog.strategy.ts';

let module: TestingModule | undefined;

afterEach(async () => {
  await module?.close();
  module = undefined;
});

const known: ModelDetails = {
  name: 'Known One',
  released: '2026-02-03',
  price: { input: 1, output: 4 },
  suitable: true
};

async function open(fetch: Fetch, details?: () => Promise<ReadonlyMap<string, ModelDetails>>) {
  module = await openSettingsModule({
    fetch,
    apiCatalog: { catalogs: async () => [], ...(details ? { details } : {}) },
    chatCatalog: { models: async () => ['gpt-6.2-sol'] }
  });

  return {
    service: module.get(AvailableModelsService),
    auth: module.get(AuthService),
    module
  };
}

function listing(...ids: string[]) {
  let requests = 0;

  return {
    count: () => requests,
    fetch: (async () => {
      requests += 1;

      return Response.json({ data: ids.map((id) => ({ id })) });
    }) satisfies Fetch
  };
}

describe('AvailableModelsService', () => {
  test('adds what the catalog knows and leaves out models that cannot do the work', async () => {
    const { service, auth } = await open(
      listing('known', 'no-tools', 'new-chat', 'whisper-9', 'lyria-4', 'nano-banana-3').fetch,
      async () =>
        new Map([
          ['known', known],
          ['no-tools', { ...known, suitable: false }]
        ])
    );

    await auth.saveApiKey({ provider: 'groq', apiKey: 'key' });

    expect(await service.availableModels({ provider: 'groq' })).toEqual({
      models: [
        { id: 'known', name: 'Known One', released: '2026-02-03', price: known.price },
        { id: 'new-chat', name: 'new-chat' }
      ]
    });
  });

  test('a description loses its Markdown before it is shortened', async () => {
    const { service, auth } = await open(async () =>
      Response.json({
        data: [
          {
            id: 'maker/one',
            name: 'One',
            description:
              'Like [Zero](https://example.com/zero), with `reasoning.mode` set.\n\n**Cost note:** uses my_long_name.'
          }
        ]
      })
    );

    await auth.saveApiKey({ provider: 'openrouter', apiKey: 'key' });

    const { models } = await service.availableModels({ provider: 'openrouter' });

    expect(models[0]?.description).toBe(
      'Like Zero, with reasoning.mode set. Cost note: uses my_long_name.'
    );
  });

  test('one listing serves repeated reads until the key changes', async () => {
    const { fetch, count } = listing('a');
    const { service, auth } = await open(fetch);
    const read = () => service.availableModels({ provider: 'groq' });

    await auth.saveApiKey({ provider: 'groq', apiKey: 'first' });
    await Promise.all([read(), read()]);
    await read();
    expect(count()).toBe(1);
    await auth.saveApiKey({ provider: 'groq', apiKey: 'second' });
    await read();
    expect(count()).toBe(2);
  });

  test('a failed listing is reported and tried again on the next read', async () => {
    let status = 503;
    const { service, auth } = await open(async () =>
      Response.json({ data: [{ id: 'a' }] }, { status })
    );

    await auth.saveApiKey({ provider: 'groq', apiKey: 'key' });
    await expect(service.availableModels({ provider: 'groq' })).rejects.toMatchObject({
      kind: 'transient'
    });
    status = 200;
    expect((await service.availableModels({ provider: 'groq' })).models).toHaveLength(1);
  });

  test('a provider without credentials is an auth failure and sends nothing', async () => {
    const { fetch, count } = listing('a');
    const { service } = await open(fetch);

    await expect(service.availableModels({ provider: 'groq' })).rejects.toMatchObject({
      kind: 'auth'
    });
    await expect(service.availableModels({ provider: 'huggingface' })).rejects.toMatchObject({
      kind: 'auth'
    });
    await expect(service.availableModels({ provider: 'nobody' })).rejects.toMatchObject({
      kind: 'invalid_input'
    });
    expect(count()).toBe(0);
  });

  test('a signed-in account lists its models with the one used without a choice', async () => {
    const { service, module: opened } = await open(async () => Response.json({ data: [] }));

    await signInAccount(opened, 'huggingface');
    const { models, defaultModel } = await service.availableModels({ provider: 'huggingface' });

    expect(defaultModel).toBeDefined();
    expect(models.map(({ id }) => id)).toEqual([defaultModel]);
  });

  test('the ChatGPT plan lists its own catalog', async () => {
    const { service } = await open(listing().fetch);

    expect((await service.availableModels({ provider: 1 })).models).toEqual([
      { id: 'gpt-6.2-sol', name: 'gpt-6.2-sol' }
    ]);
  });
});
