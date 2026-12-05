import { workspacePreferencesSchema, defaultWorkspacePreferences } from '@study/server/api';
import type { WorkspacePreferences } from '@study/server/api';
import { act, renderHook, waitFor } from '@testing-library/react';
import { vi, test } from 'vite-plus/test';

import { rpcTestTransport } from '#client/lib/api/testing.tsx';
import type { ClientTestContext } from '#client/test/scenarios.tsx';

import {
  useWorkspacePreferences,
  useWorkspacePreferenceControls
} from './workspace-preferences.queries';

function createApi() {
  return {
    read: vi.fn<() => Promise<WorkspacePreferences>>(),
    save: vi.fn<(value: WorkspacePreferences) => Promise<WorkspacePreferences>>()
  };
}

let api: ReturnType<typeof createApi>;

test.beforeEach(() => {
  api = createApi();
});

function wrapper({ rpcTestTransport }: Pick<ClientTestContext, 'rpcTestTransport'>) {
  let saved: WorkspacePreferences | undefined;

  return rpcTestTransport(async (tag, input) => {
    if (tag === 'settings.workspacePreferences') return saved ?? api.read();

    if (tag === 'settings.saveWorkspacePreferences') {
      const preferences = workspacePreferencesSchema.parse(input);

      saved = preferences;
      await api.save(preferences);

      return {};
    }

    throw new Error(`Unexpected ${tag}`);
  }).wrapper;
}

test('uses canonical defaults when preferences cannot be loaded', async ({ expect }) => {
  api.read.mockRejectedValue(new Error('Disconnected'));
  const view = renderHook(() => useWorkspacePreferences(), {
    wrapper: wrapper({ rpcTestTransport })
  });

  await waitFor(() => expect(api.read).toHaveBeenCalled());
  expect(view.result.current).toEqual(defaultWorkspacePreferences);
});

test('reads fresh preferences before a partial save and preserves another window’s changes', async ({
  expect
}) => {
  const fresh = {
    ...defaultWorkspacePreferences,
    readerFontSize: 22,
    sidebarDensity: 'compact' as const
  };

  api.read.mockResolvedValueOnce(defaultWorkspacePreferences).mockResolvedValue(fresh);
  api.save.mockImplementation(async (value) => {
    api.read.mockResolvedValue(value);

    return value;
  });
  const view = renderHook(() => useWorkspacePreferenceControls(), {
    wrapper: wrapper({ rpcTestTransport })
  });

  await waitFor(() => expect(view.result.current.query.isSuccess).toBe(true));
  await act(async () => {
    view.result.current.mutation.mutate({ spellcheck: false });
  });
  await waitFor(() => expect(api.save).toHaveBeenCalledWith({ ...fresh, spellcheck: false }));
  await waitFor(() =>
    expect(view.result.current.query.data).toEqual({ ...fresh, spellcheck: false })
  );
});
