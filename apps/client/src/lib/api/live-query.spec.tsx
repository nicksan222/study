import { noteIdSchema } from '@study/contracts';
import type { Failure, LiveFrame } from '@study/contracts';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test';

import type { RpcTransport } from './client.ts';
import type { LiveEvent, LiveListener } from './live.ts';
import { RpcProvider, rpc } from './rpc.ts';
import type { LivePolicy } from './rpc.ts';

interface Watch {
  readonly path: string;
  readonly input: unknown;
  readonly listener: LiveListener;
  active: boolean;
}

/** A transport whose live frames the test pushes; every watch is recorded. */
function liveTransport() {
  const watches: Watch[] = [];
  const transport: RpcTransport = {
    call: () => Promise.reject(new Error('unexpected call')),
    watch(path, input, listener) {
      const watch: Watch = { path: path.join('.'), input, listener, active: true };

      watches.push(watch);

      return () => {
        watch.active = false;
      };
    }
  };
  const active = () => watches.filter((watch) => watch.active);
  const push = (event: LiveEvent) =>
    act(() => {
      for (const watch of active()) watch.listener(event);
    });

  return { transport, watches, active, push };
}

const policy: LivePolicy = {
  retryDelayMs: 100,
  retryMaxDelayMs: 400,
  retryable: (error) => error.kind === 'transient',
  unauthorized: (error) => error.kind === 'auth'
};

const id = noteIdSchema.parse(1n);

const note = (title: string) => ({
  id,
  projectIds: [],
  title,
  body: '',
  archived: false,
  createdAt: 0n,
  updatedAt: 0n
});

const snapshot = (success: unknown): LiveFrame<unknown> => ({
  _tag: 'Snapshot',
  result: { _tag: 'Success', success }
});

const failure = (
  kind: Failure['kind'],
  retryAfterMs: number | null = null
): LiveFrame<unknown> => ({
  _tag: 'Snapshot',
  result: { _tag: 'Failure', failure: { kind, message: kind, retryAfterMs } }
});

function mount(server: ReturnType<typeof liveTransport>, shared = false) {
  const wrapper = ({ children }: { readonly children: ReactNode }) => (
    <RpcProvider transport={server.transport} policy={policy}>
      {children}
    </RpcProvider>
  );

  return renderHook(
    () => {
      const first = rpc.notes.get.useQuery({ id });
      const second = rpc.notes.get.useQuery({ id: noteIdSchema.parse(1n) });

      return shared ? [first, second] : [first];
    },
    { wrapper }
  );
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

test('readers of the same procedure and input share one subscription', async () => {
  const server = liveTransport();
  const view = mount(server, true);

  expect(server.watches).toHaveLength(1);
  expect(server.watches[0]!.path).toBe('notes.get');

  await server.push(snapshot(note('Cells')));
  expect(view.result.current.map((query) => query.data?.title)).toEqual(['Cells', 'Cells']);

  view.unmount();
  await act(async () => {});
  expect(server.active()).toHaveLength(0);
});

test('a refresh keeps the shown value and marks it stale until the next snapshot', async () => {
  const server = liveTransport();
  const view = mount(server);

  await server.push(snapshot(note('Cells')));
  expect(view.result.current[0]).toMatchObject({ stale: false, isFetching: false });

  await server.push({ _tag: 'Refreshing' });
  expect(view.result.current[0]).toMatchObject({
    data: { title: 'Cells' },
    stale: true,
    isFetching: true,
    isSuccess: true
  });

  await server.push(snapshot(note('Tissues')));
  expect(view.result.current[0]).toMatchObject({
    data: { title: 'Tissues' },
    stale: false,
    isFetching: false
  });
});

test('a lost connection keeps the last value and reports the disconnection', async () => {
  const server = liveTransport();
  const view = mount(server);

  await server.push(snapshot(note('Cells')));
  await server.push({ _tag: 'Disconnected' });

  expect(view.result.current[0]).toMatchObject({
    data: { title: 'Cells' },
    disconnected: true,
    stale: true,
    isError: true,
    error: { kind: 'transient' }
  });

  await server.push(snapshot(note('Cells')));
  expect(view.result.current[0]).toMatchObject({ disconnected: false, stale: false });
});

test('an authorization failure clears the shown value; other failures keep it', async () => {
  const server = liveTransport();
  const view = mount(server);

  await server.push(snapshot(note('Cells')));
  await server.push(failure('invalid_input'));
  expect(view.result.current[0]).toMatchObject({
    data: { title: 'Cells' },
    error: { kind: 'invalid_input' }
  });

  await server.push(failure('auth'));
  expect(view.result.current[0]).toMatchObject({ data: undefined, error: { kind: 'auth' } });
  expect(server.active()).toHaveLength(1);
});

test('transient failures subscribe again with capped exponential backoff', async () => {
  const server = liveTransport();
  const view = mount(server);

  for (const delay of [100, 200, 400, 400]) {
    const count = server.watches.length;

    await server.push(failure('transient'));
    expect(server.active()).toHaveLength(0);
    expect(view.result.current[0]).toMatchObject({
      isFetching: true,
      error: { kind: 'transient' }
    });

    await act(() => vi.advanceTimersByTimeAsync(delay - 1));
    expect(server.watches).toHaveLength(count);
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(server.watches).toHaveLength(count + 1);
  }

  await server.push(snapshot(note('Cells')));
  await server.push(failure('transient'));
  await act(() => vi.advanceTimersByTimeAsync(100));
  expect(server.active()).toHaveLength(1);
  expect(view.result.current[0]).toMatchObject({ data: { title: 'Cells' }, isFetching: true });
});

test('a server retry hint delays the next attempt; terminal failures are not retried', async () => {
  const server = liveTransport();
  const view = mount(server);

  await server.push(failure('transient', 300));
  await act(() => vi.advanceTimersByTimeAsync(299));
  expect(server.watches).toHaveLength(1);
  await act(() => vi.advanceTimersByTimeAsync(1));
  expect(server.watches).toHaveLength(2);

  await server.push(failure('invalid_input'));
  await act(() => vi.advanceTimersByTimeAsync(1000));
  expect(server.watches).toHaveLength(2);
  expect(view.result.current[0]).toMatchObject({
    isFetching: false,
    error: { kind: 'invalid_input' }
  });

  act(() => view.result.current[0]!.retry());
  expect(server.watches).toHaveLength(3);
  expect(view.result.current[0]).toMatchObject({ isFetching: true, stale: true });
});
