import { StudyError } from '@study/server/api';
import { act, renderHook, waitFor } from '@testing-library/react';
import { expect, test } from 'vite-plus/test';

import type { AiConfiguration } from '#client/lib/ai-settings.queries.ts';
import { rpcTestTransport } from '#client/lib/api/testing.tsx';

import { useAvailableModels } from './use-available-models.ts';

const configuration: AiConfiguration = {
  status: { signedIn: true, email: null, sharing: false, provider: 'huggingface' },
  providers: [
    { id: 'groq', name: 'Groq', configured: true },
    { id: 'mistral', name: 'Mistral', configured: false },
    { id: 'deepgram', name: 'Deepgram', configured: true }
  ],
  settings: {
    tiny: { provider: 1 },
    medium: { provider: 1 },
    smart: { provider: 1 }
  }
};

test('lists each connected provider on its own, and retries only the one that failed', async () => {
  const calls: string[] = [];
  let groqWorks = false;
  const { wrapper } = rpcTestTransport(async (_tag, input) => {
    const { provider } = input as { provider: string };

    calls.push(provider);

    if (provider === 'groq' && !groqWorks) throw new StudyError('transient', 'down');

    return { models: [{ id: `${provider}/one`, name: 'One' }], defaultModel: `${provider}/one` };
  });
  const { result } = renderHook(() => useAvailableModels(configuration), { wrapper });
  const listed = () =>
    result.current.map(({ id, models, failed, loading }) => ({
      id,
      models: models.map((model) => model.id),
      failed,
      loading
    }));

  expect(listed()).toEqual([
    { id: 'huggingface', models: [], failed: false, loading: true },
    { id: 'groq', models: [], failed: false, loading: true }
  ]);
  await waitFor(() =>
    expect(listed()).toEqual([
      { id: 'huggingface', models: ['huggingface/one'], failed: false, loading: false },
      { id: 'groq', models: [], failed: true, loading: false }
    ])
  );

  groqWorks = true;
  act(() => result.current[1]!.retry());
  await waitFor(() => expect(listed()[1]).toMatchObject({ models: ['groq/one'], failed: false }));
  expect(calls).toEqual(['huggingface', 'groq', 'groq']);
});

test('asks for nothing until the settings are known', () => {
  const { wrapper } = rpcTestTransport(async (tag) => {
    throw new Error(`Unexpected ${tag}`);
  });

  expect(renderHook(() => useAvailableModels(undefined), { wrapper }).result.current).toEqual([]);
});
