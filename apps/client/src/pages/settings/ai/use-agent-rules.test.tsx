import { AgentRule, defaultAgentRules } from '@study/server/api';
import type { AgentRules } from '@study/server/api';
import { act, renderHook, waitFor } from '@testing-library/react';
import { vi, test } from 'vite-plus/test';

import { rpcTestTransport } from '#client/lib/api/testing.tsx';

import { useAgentRules } from './use-agent-rules';

function createApi() {
  return {
    read: vi.fn<() => Promise<AgentRules>>(),
    save: vi.fn<(rules: AgentRules) => Promise<object>>()
  };
}

let api: ReturnType<typeof createApi>;

test.beforeEach(() => {
  api = createApi();
});

test('retains local drafts while incorporating refreshed preferences from another window', async ({
  expect
}) => {
  api.read.mockResolvedValue(defaultAgentRules);
  const fixture = rpcTestTransport(async (tag) => {
    if (tag === 'settings.agentRules') return api.read();

    throw new Error(tag);
  });
  const { result, unmount } = renderHook(useAgentRules, { wrapper: fixture.wrapper });

  try {
    await waitFor(() => expect(result.current.query.isSuccess).toBe(true));
    act(() => result.current.update('Keep examples.'));
    api.read.mockResolvedValue({ ...defaultAgentRules, titles: 'Use short titles.' });
    await act(async () => {
      await fixture.notify();
    });
    await waitFor(() =>
      expect(result.current.rules).toEqual({
        ...defaultAgentRules,
        pages: 'Keep examples.',
        titles: 'Use short titles.'
      })
    );
    act(() => result.current.select('unsupported-category'));
    expect(result.current.selected).toBe(AgentRule.Pages);
    expect(result.current.changed).toBe(true);
  } finally {
    unmount();
  }
});
