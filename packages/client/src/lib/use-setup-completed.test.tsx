import { renderHook } from '@testing-library/react';

import { test } from '#client/test/scenarios.tsx';

import type { AiReadiness } from './ai-readiness.ts';
import { useSetupCompleted } from './use-setup-completed.ts';

test('only a failure seen while AI needed setup becomes outdated', ({ expect }) => {
  const initialProps: { state: AiReadiness; failed: boolean } = { state: 'ready', failed: true };
  const { result, rerender } = renderHook(
    ({ state, failed }: typeof initialProps) => useSetupCompleted(state, failed),
    { initialProps }
  );

  expect(result.current).toBe(false);

  rerender({ state: 'setup', failed: true });
  expect(result.current).toBe(false);

  rerender({ state: 'checking', failed: true });
  expect(result.current).toBe(false);

  rerender({ state: 'ready', failed: true });
  expect(result.current).toBe(true);

  // A new request clears the failure, so a later one is judged on its own.
  rerender({ state: 'ready', failed: false });
  rerender({ state: 'ready', failed: true });
  expect(result.current).toBe(false);
});
