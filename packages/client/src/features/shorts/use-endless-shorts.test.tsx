import { StudyError } from '@study/server/api';
import type { ProjectId, ShortId } from '@study/server/api';
import { act, renderHook, waitFor } from '@testing-library/react';
import { vi } from 'vite-plus/test';

import { pageTestValues } from '#client/test/page-values.ts';
import { test as base } from '#client/test/scenarios.tsx';

import { useEndlessShorts, useShortsAfter } from './use-endless-shorts.ts';

type Place = Readonly<{ last?: number; shown?: string; ahead?: number; waiting?: boolean }>;

const PROJECT = 1n as ProjectId;

const connected = { signedIn: true, email: null, sharing: true };

const started = () => ({ outcome: 'started' as const });

const nothingToRead = () => ({ outcome: 'nothing_to_read' as const });

/** Watches a feed from one place to another, and records when more shorts are asked for. */
const test = base.extend('watching', ({ rpc }) => {
  const asked: unknown[] = [];

  rpc.given({
    'shorts.availability': { available: true },
    'auth.status': connected,
    'auth.providers': [],
    'settings.llmSettings': pageTestValues()['settings.llmSettings']
  });

  return {
    asked,
    answer: (answer: () => ReturnType<typeof started> | ReturnType<typeof nothingToRead>) =>
      rpc.handle({
        'shorts.more': (input) => {
          asked.push(input);

          return answer();
        }
      }),
    from: (initialProps: Place, seen?: (more: ReturnType<typeof useShortsAfter>) => void) =>
      renderHook(
        ({ last = 9, shown = 'short-6', ahead = 3, waiting = false }: Place) => {
          const lastId = BigInt(last) as ShortId;
          const more = useShortsAfter({ project: PROJECT, last: lastId, waiting });

          useEndlessShorts({ more, last: lastId, shown, ahead, waiting });
          seen?.(more);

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

test('asks for nothing without an AI provider, says so, and goes on once there is one', async ({
  rpc,
  watching,
  expect
}) => {
  rpc.given({ 'auth.status': { ...connected, signedIn: false } });
  watching.answer(started);
  const hook = watching.from({});

  await waitFor(() =>
    expect(hook.result.current.stopped).toEqual({ reason: 'not_ready', readiness: 'setup' })
  );
  hook.rerender({ shown: 'short-7', ahead: 2 });
  expect(watching.asked).toEqual([]);

  await rpc.update({ 'auth.status': connected });
  await waitFor(() => expect(watching.asked).toHaveLength(1));
  await settled(hook);
  hook.rerender({ shown: 'stopped', ahead: 0, waiting: true });
  expect(hook.result.current.stopped).toBeUndefined();

  hook.rerender({ shown: 'short-9', ahead: 0 });
  expect(hook.result.current.stopped).toBeUndefined();
  expect(watching.asked).toHaveLength(1);
});

test('keeps the end of the feed in place from the connection to the answer', async ({
  rpc,
  watching,
  expect
}) => {
  const ended: boolean[] = [];

  rpc.given({ 'auth.status': { ...connected, signedIn: false } });
  watching.answer(nothingToRead);
  const hook = watching.from({ shown: 'stopped', ahead: 0 }, ({ stopped }) => {
    ended.push(stopped !== undefined);
  });

  await waitFor(() => expect(hook.result.current.stopped).toBeDefined());
  ended.length = 0;
  await rpc.update({ 'auth.status': connected });
  await waitFor(() => expect(hook.result.current.stopped).toEqual({ reason: 'nothing_to_read' }));
  expect(new Set(ended)).toEqual(new Set([true]));
  expect(watching.asked).toHaveLength(1);
});

test('keeps saying that the AI provider could not be checked while it is checked again', async ({
  rpc,
  watching,
  expect
}) => {
  let check = Promise.withResolvers<never>();

  rpc.handle({ 'auth.status': () => check.promise });
  const hook = watching.from({});
  const unreachable = () =>
    waitFor(() =>
      expect(hook.result.current.stopped).toEqual({ reason: 'not_ready', readiness: 'unavailable' })
    );

  await waitFor(() => expect(rpc.queryClient.isFetching()).toBe(1));
  expect(hook.result.current.stopped).toBeUndefined();
  check.reject(new Error('unreachable'));
  await unreachable();

  check = Promise.withResolvers();
  act(() => void rpc.queryClient.refetchQueries());
  await waitFor(() =>
    expect(hook.result.current.stopped).toEqual({ reason: 'not_ready', readiness: 'checking' })
  );
  check.reject(new Error('unreachable'));
  await unreachable();
});

test('says nothing about the AI provider while shorts are being written or cannot be made', async ({
  rpc,
  watching,
  expect
}) => {
  rpc.given({ 'auth.status': { ...connected, signedIn: false } });
  const writing = watching.from({ waiting: true });

  await waitFor(() => expect(rpc.queryClient.isFetching()).toBe(0));
  expect(writing.result.current.stopped).toBeUndefined();

  await rpc.update({ 'shorts.availability': { available: false } });
  writing.rerender({});
  expect(writing.result.current.stopped).toBeUndefined();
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
  { stop: { reason: 'nothing_to_read' }, answer: nothingToRead },
  {
    stop: { reason: 'error', kind: 'invalid_input' },
    answer: () => {
      throw new StudyError('invalid_input', 'Unreadable request');
    }
  },
  {
    stop: { reason: 'error', kind: 'auth' },
    answer: () => {
      throw new StudyError('auth', 'Connect an account');
    }
  }
] as const)(
  'stops after $stop until there are new shorts or a retry',
  async ({ stop, answer }, { watching, expect }) => {
    watching.answer(answer);
    const hook = watching.from({});

    await waitFor(() => expect(hook.result.current.stopped).toEqual(stop));
    hook.rerender({ shown: 'short-7', ahead: 2 });
    hook.rerender({ shown: 'short-8', ahead: 1 });
    await settled(hook);
    expect(watching.asked).toHaveLength(1);

    act(() => hook.result.current.ask());
    await waitFor(() => expect(watching.asked).toHaveLength(2));
    await settled(hook);
    expect(hook.result.current.stopped).toEqual(stop);

    watching.answer(started);
    hook.rerender({ last: 10, shown: 'short-8', ahead: 2 });
    await waitFor(() => expect(watching.asked).toHaveLength(3));
    await waitFor(() => expect(hook.result.current.stopped).toBeUndefined());
  }
);
