import { livePath, wire } from '@study/contracts';
import type { LiveClientMessage, LiveFrame } from '@study/contracts';
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test';

import { LiveConnection } from './live.ts';
import type { LiveEvent } from './live.ts';

/** An in-memory socket whose server side the test drives. */
class FakeSocket extends EventTarget {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  static opened: FakeSocket[] = [];

  readyState = FakeSocket.CONNECTING;
  readonly sent: LiveClientMessage[] = [];

  constructor(readonly url: string) {
    super();
    FakeSocket.opened.push(this);
  }

  send(data: string): void {
    this.sent.push(JSON.parse(data) as LiveClientMessage);
  }

  close(): void {
    if (this.readyState === FakeSocket.CLOSED) return;

    this.readyState = FakeSocket.CLOSED;
    this.dispatchEvent(new Event('close'));
  }

  accept(): void {
    this.readyState = FakeSocket.OPEN;
    this.dispatchEvent(new Event('open'));
  }

  push(id: number, frame: LiveFrame<unknown>): void {
    this.dispatchEvent(
      new MessageEvent('message', { data: JSON.stringify({ id, frame: wire.serialize(frame) }) })
    );
  }

  /** Subscription ids currently requested on this socket. */
  subscribed(): number[] {
    const ids = new Set<number>();

    for (const message of this.sent)
      if (message.event === 'subscribe') ids.add(message.data.id);
      else ids.delete(message.data.id);

    return [...ids];
  }
}

const original = globalThis.WebSocket;

beforeEach(() => {
  FakeSocket.opened = [];
  globalThis.WebSocket = FakeSocket as unknown as typeof WebSocket;
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  globalThis.WebSocket = original;
});

const connection = (options: Partial<ConstructorParameters<typeof LiveConnection>[0]> = {}) =>
  new LiveConnection({
    url: () => 'http://study.test',
    livenessTimeoutMs: 1000,
    reconnectDelayMs: 100,
    reconnectMaxDelayMs: 400,
    ...options
  });

const latestSocket = () => FakeSocket.opened.at(-1)!;

test('watches share one socket that closes with the last watch', async () => {
  const live = connection();
  const first = live.watch(['projects', 'list'], { limit: 10 }, () => {});
  const second = live.watch(['notes', 'get'], { id: 1n }, () => {});

  await vi.advanceTimersByTimeAsync(0);
  expect(FakeSocket.opened).toHaveLength(1);
  expect(latestSocket().url).toBe(`ws://study.test${livePath}`);

  latestSocket().accept();
  expect(latestSocket().subscribed()).toEqual([1, 2]);

  first();
  expect(latestSocket().subscribed()).toEqual([2]);
  expect(latestSocket().readyState).toBe(FakeSocket.OPEN);

  second();
  expect(latestSocket().readyState).toBe(FakeSocket.CLOSED);
});

test('frames reach only their own watch, with wire values decoded', async () => {
  const live = connection();
  const first: LiveEvent[] = [];
  const second: LiveEvent[] = [];

  live.watch(['notes', 'get'], { id: 1n }, (event) => first.push(event));
  live.watch(['notes', 'get'], { id: 2n }, (event) => second.push(event));
  await vi.advanceTimersByTimeAsync(0);
  latestSocket().accept();

  latestSocket().push(2, { _tag: 'Snapshot', result: { _tag: 'Success', success: { id: 2n } } });

  expect(first).toEqual([]);
  expect(second).toEqual([{ _tag: 'Snapshot', result: { _tag: 'Success', success: { id: 2n } } }]);
  expect(latestSocket().sent[1]).toEqual({
    event: 'subscribe',
    data: { id: 2, path: ['notes', 'get'], input: wire.serialize({ id: 2n }) }
  });
});

test('heartbeats keep the socket alive; silence past the timeout disconnects', async () => {
  const live = connection();
  const events: LiveEvent[] = [];

  live.watch(['projects', 'list'], {}, (event) => events.push(event));
  await vi.advanceTimersByTimeAsync(0);
  const socket = latestSocket();

  socket.accept();
  await vi.advanceTimersByTimeAsync(900);
  socket.push(1, { _tag: 'Heartbeat' });
  await vi.advanceTimersByTimeAsync(900);

  expect(socket.readyState).toBe(FakeSocket.OPEN);
  expect(events).toEqual([{ _tag: 'Heartbeat' }]);

  await vi.advanceTimersByTimeAsync(100);

  expect(socket.readyState).toBe(FakeSocket.CLOSED);
  expect(events.at(-1)).toEqual({ _tag: 'Disconnected' });
});

test('reconnects with exponential backoff, capped, and subscribes every watch again', async () => {
  const live = connection();
  const events: LiveEvent[] = [];

  live.watch(['projects', 'list'], {}, (event) => events.push(event));
  live.watch(['notes', 'get'], { id: 1n }, () => {});
  await vi.advanceTimersByTimeAsync(0);

  for (const delay of [100, 200, 400, 400]) {
    const count = FakeSocket.opened.length;

    latestSocket().close();
    await vi.advanceTimersByTimeAsync(delay - 1);
    expect(FakeSocket.opened).toHaveLength(count);
    await vi.advanceTimersByTimeAsync(1);
    expect(FakeSocket.opened).toHaveLength(count + 1);
  }

  expect(events.filter((event) => event._tag === 'Disconnected')).toHaveLength(4);

  latestSocket().accept();
  expect(latestSocket().subscribed()).toEqual([1, 2]);

  latestSocket().push(1, { _tag: 'Heartbeat' });
  latestSocket().close();
  await vi.advanceTimersByTimeAsync(100);
  expect(FakeSocket.opened).toHaveLength(6);
});

test('closing drops a pending reconnect', async () => {
  const live = connection();
  const stop = live.watch(['projects', 'list'], {}, () => {});

  await vi.advanceTimersByTimeAsync(0);
  latestSocket().close();
  stop();
  await vi.advanceTimersByTimeAsync(1000);

  expect(FakeSocket.opened).toHaveLength(1);
});
