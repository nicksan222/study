import { StudyError } from '@study/server/api';
import type { ProjectId, ShortId } from '@study/server/api';
import { act, renderHook, waitFor } from '@testing-library/react';
import { vi } from 'vite-plus/test';

import { test as base } from '#client/test/scenarios.tsx';

import { useEndlessShorts, useShortsAfter } from './use-endless-shorts.ts';

type Place = Readonly<{ last?: number; shown?: string; ahead?: number; waiting?: boolean }>;

const PROJECT = 1n as ProjectId;

const started = () => ({ outcome: 'started' as const });

const nothingToRead = () => ({ outcome: 'nothing_to_read' as const });

/** Watches a feed from one place to another, and records when more shorts are asked for. */
const test = base.extend('watching', ({ rpc }) => {
  const asked: unknown[] = [];

  rpc.given({ 'shorts.availability': { available: true } });

  return {
    asked,
    answer: (answer: () => ReturnType<typeof started> | ReturnType<typeof nothingToRead>) =>
      rpc.handle({
        'shorts.more': (input) => {
          asked.push(input);

          return answer();
        }
      }),
    from: (initialProps: Place) =>
      renderHook(
        ({ last = 9, shown = 'short-6', ahead = 3, waiting = false }: Place) => {
          const lastId = BigInt(last) as ShortId;
          const more = useShortsAfter(PROJECT, lastId);

          useEndlessShorts({ more, last: lastId, shown, ahead, waiting });

          return more;
        },
        { wrapper: rpc.wrapper, initialProps }
      )
  };
});

/** Whether the page is on screen, which jsdom cannot change. */
function pageVisibility() {
  const hidden = vi.spyOn(document, 'hidden', 'get');

  return (visible: boolean) => {
    hidden.mockReturnValue(!visible);
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
  };
}

const settled = ({ result }: Readonly<{ result: { current: { pending: boolean } } }>) =>
  waitFor(() => {
    if (result.current.pending) throw new Error('Still asking');
  });

test('asks for more once three shorts are left, and not while four are', async ({
  rpc,
  watching,
  expect
}) => {
  watching.answer(started);
  const hook = watching.from({ shown: 'short-5', ahead: 4 });

  await waitFor(() => expect(rpc.queryClient.isFetching()).toBe(0));
  expect(watching.asked).toEqual([]);

  hook.rerender({ shown: 'short-6', ahead: 3 });
  await waitFor(() =>
    expect(watching.asked).toEqual([{ projectId: PROJECT, topic: 'More from your sources' }])
  );
});

test('asks once for the same place, and again when new shorts run out', async ({
  watching,
  expect
}) => {
  watching.answer(started);
  const hook = watching.from({});

  await waitFor(() => expect(watching.asked).toHaveLength(1));
  await settled(hook);
  hook.rerender({ waiting: true });
  hook.rerender({ waiting: true, shown: 'short-7', ahead: 2 });
  hook.rerender({ last: 19, shown: 'short-7', ahead: 12 });
  expect(watching.asked).toHaveLength(1);

  hook.rerender({ last: 19, shown: 'short-16', ahead: 3 });
  await waitFor(() => expect(watching.asked).toHaveLength(2));
});

test('waits until the page is on screen', async ({ rpc, watching, expect }) => {
  const show = pageVisibility();

  show(false);
  watching.answer(started);
  watching.from({});
  await waitFor(() => expect(rpc.queryClient.isFetching()).toBe(0));
  expect(watching.asked).toEqual([]);

  show(true);
  await waitFor(() => expect(watching.asked).toHaveLength(1));
});

test('never asks where videos cannot be made', async ({ rpc, watching, expect }) => {
  rpc.given({ 'shorts.availability': { available: false } });
  watching.answer(started);
  const hook = watching.from({});

  await waitFor(() => expect(rpc.queryClient.isFetching()).toBe(0));
  hook.rerender({ shown: 'short-7', ahead: 2 });
  await settled(hook);
  expect(watching.asked).toEqual([]);
});

test('leaves a request that was given up alone until the student moves on', async ({
  watching,
  expect
}) => {
  watching.answer(started);
  const hook = watching.from({ waiting: true, shown: 'request-1', ahead: 0 });

  hook.rerender({ shown: 'short-9', ahead: 0 });
  await settled(hook);
  expect(watching.asked).toEqual([]);

  hook.rerender({ shown: 'short-8', ahead: 1 });
  await waitFor(() => expect(watching.asked).toHaveLength(1));
});

test.for([
  { reason: 'nothing_to_read', answer: nothingToRead },
  {
    reason: 'error',
    answer: () => {
      throw new StudyError('invalid_input', 'Unreadable request');
    }
  }
] as const)(
  'stops after $reason until there are new shorts or a retry',
  async ({ reason, answer }, { watching, expect }) => {
    watching.answer(answer);
    const hook = watching.from({});

    await waitFor(() => expect(hook.result.current.stopped).toBe(reason));
    hook.rerender({ shown: 'short-7', ahead: 2 });
    hook.rerender({ shown: 'short-8', ahead: 1 });
    await settled(hook);
    expect(watching.asked).toHaveLength(1);

    act(() => hook.result.current.ask());
    await waitFor(() => expect(watching.asked).toHaveLength(2));
    await settled(hook);
    expect(hook.result.current.stopped).toBe(reason);

    watching.answer(started);
    hook.rerender({ last: 10, shown: 'short-8', ahead: 2 });
    await waitFor(() => expect(watching.asked).toHaveLength(3));
    await waitFor(() => expect(hook.result.current.stopped).toBeUndefined());
  }
);
