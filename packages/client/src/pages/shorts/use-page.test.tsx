import { renderHook, waitFor } from '@testing-library/react';
import { vi } from 'vite-plus/test';

import { rpcValuesTransport } from '#client/lib/api/testing.tsx';
import { test } from '#client/test/scenarios.tsx';

test('offers to make shorts until this browser is known to be unable to', async ({
  moduleMocks,
  expect
}) => {
  moduleMocks.use(vi.doMock('@tanstack/react-router', () => ({ useSearch: () => ({}) })));
  const { usePage } = await import('./use-page.ts');
  const fixture = rpcValuesTransport({
    'shorts.availability': { available: false },
    'shorts.storage': { count: 0, bytes: 0 }
  });
  const { result, unmount } = renderHook(usePage, { wrapper: fixture.wrapper });

  expect(result.current.canMake).toBe(true);
  await waitFor(() => expect(result.current.canMake).toBe(false));
  unmount();
});
