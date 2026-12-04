import type { ClientLink } from '@orpc/client';
import { ORPCError } from '@orpc/client';
import { os } from '@orpc/server';
import { RPCHandler } from '@orpc/server/fetch';
import { StudyError, wireJsonSerializers } from '@study/contracts';
import type { Change } from '@study/contracts';
import { useQuery } from '@tanstack/react-query';
import { act } from 'react';
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vite-plus/test';

import { createServerLink, orpc } from './index.ts';
import { ApiProvider, useChangeStreamStatus } from './provider.tsx';
import { createQueryClient } from './query-client.ts';

/** A change stream the test drives: `emit` sends a change, `drop` ends the connection. */
function changeStream() {
  let push: ((change: Change) => void) | undefined;
  let fail: ((error: unknown) => void) | undefined;
  let connections = 0;

  return {
    get connections() {
      return connections;
    },
    open(signal: AbortSignal | undefined): AsyncIterator<Change> {
      connections++;
      const queue: Change[] = [];
      let wake: (() => void) | undefined;
      let failure: unknown;

      push = (change) => {
        queue.push(change);
        wake?.();
      };
      fail = (error) => {
        failure = error;
        wake?.();
      };
      signal?.addEventListener('abort', () => fail?.(signal.reason), { once: true });

      return {
        async next() {
          for (;;) {
            if (failure) throw failure;

            const value = queue.shift();

            if (value) return { value, done: false };

            await new Promise<void>((resolve) => {
              wake = resolve;
            });
          }
        }
      };
    },
    emit: (change: Change) => push?.(change),
    drop: () => fail?.(new StudyError('transient', 'connection lost'))
  };
}

type Reader = (tag: string, input: unknown) => unknown;

function fakeServer(read: Reader) {
  const stream = changeStream();
  const calls = new Map<string, number>();
  const link: ClientLink<object> = {
    async call(path, input, options) {
      const tag = path.join('.');

      if (tag === 'system.changes')
        return { [Symbol.asyncIterator]: () => stream.open(options.signal) };

      calls.set(tag, (calls.get(tag) ?? 0) + 1);

      return read(tag, input);
    }
  };
  const queryClient = createQueryClient();

  function wrapper({ children }: { readonly children: ReactNode }) {
    return (
      <ApiProvider transport={link} queryClient={queryClient}>
        {children}
      </ApiProvider>
    );
  }

  return { stream, queryClient, wrapper, calls: (tag: string) => calls.get(tag) ?? 0 };
}

let cleanups: (() => void)[] = [];

afterEach(() => {
  for (const cleanup of cleanups) cleanup();

  cleanups = [];
});

/** Mounts `hook` inside `wrapper` and exposes its latest result until the test ends. */
function renderHook<Result>(
  hook: () => Result,
  { wrapper: Wrapper }: { readonly wrapper: (props: { readonly children: ReactNode }) => ReactNode }
) {
  const result = { current: undefined as Result };
  const element = document.createElement('div');
  const root = createRoot(element);

  function Probe() {
    result.current = hook();

    return null;
  }

  document.body.append(element);
  act(() =>
    root.render(
      <Wrapper>
        <Probe />
      </Wrapper>
    )
  );
  cleanups.push(() => {
    act(() => root.unmount());
    element.remove();
  });

  return { result };
}

const waitFor = vi.waitFor;

function useTwoReads() {
  return {
    projects: useQuery(orpc.projects.list.queryOptions({ input: {} as never })),
    models: useQuery(orpc.settings.modelUpdates.queryOptions({ input: {} })),
    status: useChangeStreamStatus()
  };
}

test('a committed change refetches only queries that read one of its scopes', async () => {
  const server = fakeServer((tag) => (tag === 'projects.list' ? { items: [] } : []));
  const view = renderHook(useTwoReads, { wrapper: server.wrapper });

  await waitFor(() => expect(view.result.current.status).toBe('connected'));
  await waitFor(() => expect(view.result.current.projects.isFetching).toBe(false));
  await waitFor(() => expect(view.result.current.models.isFetching).toBe(false));

  const projects = server.calls('projects.list');
  const models = server.calls('settings.modelUpdates');

  server.stream.emit(['notes']);

  await waitFor(() => expect(server.calls('projects.list')).toBe(projects + 1));
  expect(server.calls('settings.modelUpdates')).toBe(models);
});

test('every reconnect refetches every query and reports the outage meanwhile', async () => {
  const server = fakeServer((tag) => (tag === 'projects.list' ? { items: [] } : []));
  const view = renderHook(useTwoReads, { wrapper: server.wrapper });

  await waitFor(() => expect(view.result.current.status).toBe('connected'));
  await waitFor(() => expect(view.result.current.models.isFetching).toBe(false));

  const models = server.calls('settings.modelUpdates');

  server.stream.drop();

  await waitFor(() => expect(view.result.current.status).toBe('reconnecting'));
  await waitFor(() => expect(view.result.current.status).toBe('connected'));
  expect(server.stream.connections).toBe(2);
  await waitFor(() => expect(server.calls('settings.modelUpdates')).toBe(models + 1));
});

test('an authorization failure clears data the reader may no longer see', async () => {
  let allowed = true;
  const server = fakeServer(() => {
    if (!allowed) throw new StudyError('auth', 'signed out');

    return [];
  });
  const view = renderHook(() => useQuery(orpc.settings.modelUpdates.queryOptions({ input: {} })), {
    wrapper: server.wrapper
  });

  await waitFor(() => expect(view.result.current.data).toStrictEqual([]));

  allowed = false;
  await view.result.current.refetch();

  await waitFor(() => expect(view.result.current.error?.kind).toBe('auth'));
  expect(view.result.current.data).toBeUndefined();
  expect(server.calls('settings.modelUpdates')).toBe(2);
});

test('transient failures retry after their hint and other kinds fail at once', async () => {
  let failures = 1;
  const server = fakeServer((tag) => {
    if (tag === 'projects.list') throw new StudyError('not_found', 'gone');

    if (failures-- > 0) throw new StudyError('transient', 'busy', { retryAfterMs: 1 });

    return [];
  });
  const view = renderHook(
    () => ({
      models: useQuery(orpc.settings.modelUpdates.queryOptions({ input: {} })),
      projects: useQuery(orpc.projects.list.queryOptions({ input: {} as never }))
    }),
    { wrapper: server.wrapper }
  );

  await waitFor(() => expect(view.result.current.models.data).toStrictEqual([]));
  await waitFor(() => expect(view.result.current.projects.error?.kind).toBe('not_found'));
  expect(server.calls('settings.modelUpdates')).toBe(2);
  expect(server.calls('projects.list')).toBe(1);
});

test('server failures decode to their public kind and transport failures are transient', async () => {
  const handler = new RPCHandler(
    {
      system: {
        health: os.handler(() => {
          throw new ORPCError('TOO_MANY_REQUESTS', {
            data: { kind: 'rate_limited', message: 'slow down', retryAfterMs: 250 }
          });
        })
      }
    },
    { customJsonSerializers: wireJsonSerializers }
  );
  const served = createServerLink({
    url: () => 'http://study.test',
    fetch: async (request) =>
      (await handler.handle(request, { prefix: '/rpc' })).response ??
      new Response(null, { status: 404 })
  });
  const offline = createServerLink({
    url: () => 'http://study.test',
    fetch: () => Promise.reject(new TypeError('network down'))
  });

  const decoded = await served
    .call(['system', 'health'], {}, { context: {} })
    .catch((error: unknown) => error);

  expect(decoded).toBeInstanceOf(StudyError);
  expect(decoded).toMatchObject({ kind: 'rate_limited', retryAfterMs: 250 });

  const lost = await offline
    .call(['system', 'health'], {}, { context: {} })
    .catch((error: unknown) => error);

  expect(lost).toBeInstanceOf(StudyError);
  expect(lost).toMatchObject({ kind: 'transient' });
});
