import type { ErrorKind } from '@study/server/api';
import { renderHook } from '@testing-library/react';

import { test } from '#client/test/scenarios.tsx';

import type { AiReadiness } from './ai-readiness.ts';
import { useSetupCompleted } from './use-setup-completed.ts';

test('only a failure seen while AI needed setup becomes outdated', ({ expect }) => {
  const initialProps: { state: AiReadiness; failure: ErrorKind | null } = {
    state: 'ready',
    failure: 'auth'
  };
  const { result, rerender } = renderHook(
    ({ state, failure }: typeof initialProps) => useSetupCompleted(state, failure),
    { initialProps }
  );

  expect(result.current).toBe(false);

  rerender({ state: 'setup', failure: 'auth' });
  expect(result.current).toBe(false);

  rerender({ state: 'checking', failure: 'auth' });
  expect(result.current).toBe(false);

  rerender({ state: 'ready', failure: 'auth' });
  expect(result.current).toBe(true);

  // A new request clears the failure, so a later one is judged on its own.
  rerender({ state: 'ready', failure: null });
  rerender({ state: 'ready', failure: 'auth' });
  expect(result.current).toBe(false);
});

test('a failure that Settings could not fix stays after setup', ({ expect }) => {
  const initialProps: { state: AiReadiness } = { state: 'setup' };
  const { result, rerender } = renderHook(
    ({ state }: typeof initialProps) => useSetupCompleted(state, 'transient'),
    { initialProps }
  );

  rerender({ state: 'ready' });
  expect(result.current).toBe(false);
});
