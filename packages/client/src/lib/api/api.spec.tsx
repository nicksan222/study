import { ORPCError } from '@orpc/client';
import { os } from '@orpc/server';
import { RPCHandler } from '@orpc/server/fetch';
import { RPCHandler as PortRPCHandler } from '@orpc/server/message-port';
import { libraryStatusMessage, StudyError, wireJsonSerializers } from '@study/server/api';
import type { Change } from '@study/server/api';
import { createControlledOperation } from '@study/server/testing/support';
import { QueryObserver, useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { afterEach, expect, onTestFinished, test, vi } from 'vite-plus/test';

import { createReactHarness } from '#client/test/react.ts';

import { connectBackend, useOpenElsewhere, worker } from './backend.ts';
import { createServerLink, orpc } from './index.ts';
import type { ServerLink } from './index.ts';
import { ApiProvider, useChangeStreamStatus } from './provider.tsx';
import { createQueryClient, externalRefreshMs } from './query-client.ts';

/** A change stream the test drives: `emit` sends a change, `drop` ends the connection. */
function changeStream() {
  let push: ((change: Change) => void) | undefined;
  let fail: ((error: unknown) => void) | undefined;
  let connections = 0;

  return {
    get connections() {
      return connections;
    },
    open(signal: AbortSignal | undefined): AsyncIterableIterator<Change> {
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
        [Symbol.asyncIterator]() {
          return this;
        },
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
  const link: ServerLink = {
    async call(path, input, options) {
      const tag = path.join('.');

      if (tag === 'system.changes') return stream.open(options.signal);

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

let harnesses: ReturnType<typeof createReactHarness>[] = [];

afterEach(() => {
  for (const harness of harnesses) harness.close();

  harnesses = [];
});

/** Mounts a hook inside the server's provider until the test ends. */
function mountHook<Result>(server: ReturnType<typeof fakeServer>, hook: () => Result) {
  const harness = createReactHarness(server.wrapper);

  harnesses.push(harness);

  return harness.renderHook(hook);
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
  const view = mountHook(server, useTwoReads);

  await waitFor(() => expect(view.result.current.status).toBe('connected'));
  await waitFor(() => expect(view.result.current.projects.isFetching).toBe(false));
  await waitFor(() => expect(view.result.current.models.isFetching).toBe(false));

  const projects = server.calls('projects.list');
  const models = server.calls('settings.modelUpdates');

  server.stream.emit(['notes']);

  await waitFor(() => expect(server.calls('projects.list')).toBe(projects + 1));
  expect(server.calls('settings.modelUpdates')).toBe(models);
});

test.each(['initial read', 'change refresh'] as const)(
  'commits during a held %s update other reads immediately and refresh the held read once afterward',
  async (phase) => {
    const held = createControlledOperation<void, void>(() => {}, { hold: true });
    let hold = phase === 'initial read';
    let revision = 1n;
    const server = fakeServer(async (tag) => {
      if (tag !== 'projects.list') return [];

      const next = revision;

      if (hold) await held.run(undefined);

      return { items: [], next };
    });
    const view = mountHook(server, useTwoReads);

    try {
      await waitFor(() => expect(view.result.current.status).toBe('connected'));
      await waitFor(() => expect(view.result.current.models.isSuccess).toBe(true));

      if (phase === 'change refresh') {
        await waitFor(() => expect(view.result.current.projects.isSuccess).toBe(true));
        hold = true;
        server.stream.emit(['notes']);
      }

      const expectedCalls = phase === 'initial read' ? 1 : 2;

      await waitFor(() => expect(server.calls('projects.list')).toBe(expectedCalls));
      const models = server.calls('settings.modelUpdates');

      revision = 2n;
      server.stream.emit(['notes']);
      revision = 3n;
      server.stream.emit(['settings']);
      await waitFor(() => expect(server.calls('settings.modelUpdates')).toBe(models + 1));
      expect(server.calls('projects.list')).toBe(expectedCalls);

      hold = false;
      held.release();
      await waitFor(() => expect(view.result.current.projects.data).toMatchObject({ next: 3n }));
      expect(server.calls('projects.list')).toBe(expectedCalls + 1);
    } finally {
      held.release();
    }
  }
);

test('unmounting the change stream discards a trailing refresh while another reader stays mounted', async () => {
  const held = createControlledOperation<void, void>(() => {}, { hold: true });
  const server = fakeServer(async (tag) => {
    if (tag !== 'projects.list') return [];

    await held.run(undefined);

    return { items: [], next: null };
  });
  const view = mountHook(server, useTwoReads);
  const projects = new QueryObserver(
    server.queryClient,
    orpc.projects.list.queryOptions({ input: {} as never })
  );
  const unsubscribe = projects.subscribe(() => {});

  try {
    await waitFor(() => expect(view.result.current.status).toBe('connected'));
    await waitFor(() => expect(view.result.current.models.isSuccess).toBe(true));
    const models = server.calls('settings.modelUpdates');

    server.stream.emit(['settings']);
    await waitFor(() => expect(server.calls('settings.modelUpdates')).toBe(models + 1));
    view.unmount();
    held.release();
    await waitFor(() => expect(projects.getCurrentResult().isSuccess).toBe(true));
    expect(server.calls('projects.list')).toBe(1);
  } finally {
    held.release();
    unsubscribe();
  }
});

test('every reconnect refetches every query and reports the outage meanwhile', async () => {
  const server = fakeServer((tag) => (tag === 'projects.list' ? { items: [] } : []));
  const view = mountHook(server, useTwoReads);

  await waitFor(() => expect(view.result.current.status).toBe('connected'));
  await waitFor(() => expect(view.result.current.models.isFetching).toBe(false));

  const models = server.calls('settings.modelUpdates');

  server.stream.drop();

  await waitFor(() => expect(view.result.current.status).toBe('reconnecting'));
  await waitFor(() => expect(view.result.current.status).toBe('connected'));
  expect(server.stream.connections).toBe(2);
  await waitFor(() => expect(server.calls('settings.modelUpdates')).toBe(models + 1));
  const projects = server.calls('projects.list');

  server.stream.emit(['notes']);
  await waitFor(() => expect(server.calls('projects.list')).toBe(projects + 1));
  expect(view.result.current.status).toBe('connected');
});

test('an authorization failure clears data the reader may no longer see', async () => {
  let allowed = true;
  const server = fakeServer(() => {
    if (!allowed) throw new StudyError('auth', 'signed out');

    return [];
  });
  const view = mountHook(server, () =>
    useQuery(orpc.settings.modelUpdates.queryOptions({ input: {} }))
  );

  await waitFor(() => expect(view.result.current.data).toStrictEqual([]));

  allowed = false;
  await view.result.current.refetch();

  await waitFor(() => expect(view.result.current.error?.kind).toBe('auth'));
  expect(view.result.current.data).toBeUndefined();
  expect(server.calls('settings.modelUpdates')).toBe(2);
});

test('an external read keeps polling while it answers and waits for a retry once it fails', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });

  try {
    let supported = true;
    const server = fakeServer(() => {
      if (!supported) throw new StudyError('unsupported', 'no speech engine');

      return { state: 'missing' };
    });
    const view = mountHook(server, () => useQuery(orpc.voice.status.queryOptions({ input: {} })));

    await waitFor(() => expect(view.result.current.isSuccess).toBe(true));
    await vi.advanceTimersByTimeAsync(3 * externalRefreshMs);
    expect(server.calls('voice.status')).toBeGreaterThanOrEqual(3);

    supported = false;
    await waitFor(() => expect(view.result.current.error?.kind).toBe('unsupported'));
    const failed = server.calls('voice.status');

    await vi.advanceTimersByTimeAsync(5 * externalRefreshMs);
    expect(server.calls('voice.status')).toBe(failed);
    expect(view.result.current.isFetching).toBe(false);

    await view.result.current.refetch();
    expect(server.calls('voice.status')).toBe(failed + 1);
  } finally {
    vi.useRealTimers();
  }
});

test('transient failures retry after their hint and other kinds fail at once', async () => {
  let failures = 1;
  const server = fakeServer((tag) => {
    if (tag === 'projects.list') throw new StudyError('not_found', 'gone');

    if (failures-- > 0) throw new StudyError('transient', 'busy', { retryAfterMs: 1 });

    return [];
  });
  const view = mountHook(server, () => ({
    models: useQuery(orpc.settings.modelUpdates.queryOptions({ input: {} })),
    projects: useQuery(orpc.projects.list.queryOptions({ input: {} as never }))
  }));

  await waitFor(() => expect(view.result.current.models.data).toStrictEqual([]));
  await waitFor(() => expect(view.result.current.projects.error?.kind).toBe('not_found'));
  expect(server.calls('settings.modelUpdates')).toBe(2);
  expect(server.calls('projects.list')).toBe(1);
});

test('a call made while another tab holds the library is answered once that tab lets go', async () => {
  const router = { system: { health: os.handler(() => ({ workersRunning: true })) } };
  const channel = new MessageChannel();

  channel.port1.start();
  const backend = worker(() => channel.port1);

  onTestFinished(connectBackend(backend));
  onTestFinished(() => {
    channel.port1.close();
    channel.port2.close();
  });
  const harness = createReactHarness();

  harnesses.push(harness);
  const { result } = harness.renderHook(() => useOpenElsewhere());
  const answer = backend.link.call(['system', 'health'], {}, { context: {} });

  expect(result.current).toBe(false);
  channel.port2.postMessage(libraryStatusMessage('waiting'));
  await waitFor(() => expect(result.current).toBe(true));

  // The held call is still queued on the port, and is read once the server starts it.
  channel.port2.postMessage(libraryStatusMessage('ready'));
  new PortRPCHandler(router, { customJsonSerializers: wireJsonSerializers }).upgrade(channel.port2);
  channel.port2.start();

  expect(await answer).toStrictEqual({ workersRunning: true });
  await waitFor(() => expect(result.current).toBe(false));
});

test('server failures decode to their public kind over HTTP and message ports, and transport failures are transient', async () => {
  const router = {
    system: {
      health: os.handler(() => {
        throw new ORPCError('TOO_MANY_REQUESTS', {
          data: { kind: 'rate_limited', message: 'slow down', retryAfterMs: 250 }
        });
      })
    }
  };
  const handler = new RPCHandler(router, { customJsonSerializers: wireJsonSerializers });
  const channel = new MessageChannel();

  new PortRPCHandler(router, { customJsonSerializers: wireJsonSerializers }).upgrade(channel.port2);
  channel.port1.start();
  channel.port2.start();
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

  const inWorker = await worker(() => channel.port1)
    .link.call(['system', 'health'], {}, { context: {} })
    .catch((error: unknown) => error);

  expect(inWorker).toBeInstanceOf(StudyError);
  expect(inWorker).toMatchObject({ kind: 'rate_limited', retryAfterMs: 250 });

  const lost = await offline
    .call(['system', 'health'], {}, { context: {} })
    .catch((error: unknown) => error);

  expect(lost).toBeInstanceOf(StudyError);
  expect(lost).toMatchObject({ kind: 'transient' });
});
