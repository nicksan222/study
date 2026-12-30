import { renderHook } from '@testing-library/react';
import { expect, test } from 'vite-plus/test';

import { useHeld } from './use-held.ts';

type Props = Readonly<{ value: string; holding: boolean }>;

test('keeps the earlier value while holding, and then takes the new one', () => {
  const { result, rerender } = renderHook(({ value, holding }: Props) => useHeld(value, holding), {
    initialProps: { value: 'unknown', holding: true }
  });

  expect(result.current).toBeUndefined();

  rerender({ value: 'writing', holding: false });
  expect(result.current).toBe('writing');

  rerender({ value: 'done', holding: true });
  expect(result.current).toBe('writing');

  rerender({ value: 'done', holding: false });
  expect(result.current).toBe('done');
});
