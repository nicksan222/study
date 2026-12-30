import { StudyError } from '@study/server/api';
import type { Short } from '@study/server/api';
import { act, renderHook, waitFor } from '@testing-library/react';

import { test } from '#client/test/scenarios.tsx';
import { shortFixture } from '#client/test/shorts-library.ts';

import { useWatchedShorts } from './use-watched-shorts.ts';

test('marks a short once both rested on and seen, and again only if that failed', async ({
  rpc,
  expect
}) => {
  const asked: bigint[] = [];
  const [first, second, known] = [
    shortFixture(1),
    shortFixture(2),
    shortFixture(3, { watched: true })
  ];
  let broken = true;

  rpc.handle({
    'shorts.watched': ({ id }) => {
      asked.push(id);

      if (broken) throw new StudyError('invalid_input', 'Busy');
    }
  });
  const { result, rerender } = renderHook((rested: Short | undefined) => useWatchedShorts(rested), {
    wrapper: rpc.wrapper,
    initialProps: undefined
  });

  act(() => result.current(first!.id));
  expect(asked).toEqual([]);

  rerender(first);
  await waitFor(() => expect(asked).toEqual([1n]));
  await waitFor(() => expect(rpc.queryClient.isMutating()).toBe(0));

  broken = false;
  rerender(undefined);
  rerender(first);
  await waitFor(() => expect(asked).toEqual([1n, 1n]));
  await waitFor(() => expect(rpc.queryClient.isMutating()).toBe(0));

  rerender(undefined);
  rerender(first);
  rerender(known);
  act(() => result.current(known!.id));
  rerender(second);
  act(() => result.current(second!.id));
  await waitFor(() => expect(asked).toEqual([1n, 1n, 2n]));
});
