import { saveModelTierSchema, apiKeyInputSchema } from '@study/server/api';
import { act, renderHook, waitFor } from '@testing-library/react';
import { vi, test } from 'vite-plus/test';

import { rpcTestTransport } from '#client/lib/api/testing.tsx';
import type { ClientTestContext } from '#client/test/scenarios.tsx';

import { useProviderSettings } from './use-provider-settings';

function createOperations() {
  return {
    saveAiSettings: vi.fn().mockResolvedValue({}),
    saveProviderApiKey: vi.fn().mockResolvedValue(undefined)
  };
}

let operations: ReturnType<typeof createOperations>;

test.beforeEach(() => {
  operations = createOperations();
});

const data = {
  settings: {
    tiny: { provider: 1 as const },
    medium: { provider: 'anthropic', model: 'old-model' },
    smart: { provider: 1 as const }
  },
  providers: [
    {
      id: 'anthropic',
      name: 'Anthropic',
      configured: false
    }
  ],
  status: { signedIn: false, email: null, sharing: false }
};

function mount({
  rpcTestTransport,
  renderHook
}: Pick<ClientTestContext, 'rpcTestTransport' | 'renderHook'>) {
  const fixture = rpcTestTransport(async (tag, input) => {
    if (tag === 'settings.saveModelTier')
      return operations.saveAiSettings(saveModelTierSchema.parse(input));

    if (tag === 'auth.saveApiKey')
      return operations.saveProviderApiKey(apiKeyInputSchema.parse(input));

    throw new Error(tag);
  });

  return renderHook(() => useProviderSettings(data), { wrapper: fixture.wrapper });
}

test('a combined selection saves its provider and model together and preserves other tiers', async ({
  expect
}) => {
  const { result } = mount({ rpcTestTransport, renderHook });

  act(() => result.current.setSetup('tiny', { provider: 'anthropic', model: 'new-model' }));
  await waitFor(() =>
    expect(operations.saveAiSettings).toHaveBeenCalledWith({
      tier: 'tiny',
      setup: { provider: 'anthropic', model: 'new-model' }
    })
  );
  expect(operations.saveAiSettings).toHaveBeenCalledTimes(1);
  act(() => result.current.setSetup('medium', { provider: 1 }));
  await waitFor(() =>
    expect(operations.saveAiSettings).toHaveBeenCalledWith({
      tier: 'medium',
      setup: { provider: 1 }
    })
  );
});

test('submits write-only credentials once and clears mutation presentation', async ({ expect }) => {
  const { result } = mount({ rpcTestTransport, renderHook });

  await act(async () => {
    await result.current.saveApiKey('anthropic', 'temporary-secret');
  });
  expect(operations.saveProviderApiKey).toHaveBeenCalledWith({
    provider: 'anthropic',
    apiKey: 'temporary-secret'
  });
  expect(result.current.pending).toBe(false);
  expect(result.current.error).toBe(false);
});
