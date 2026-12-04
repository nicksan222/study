import { livePath, wire } from '@study/contracts';
import type {
  LiveClientMessage,
  LiveFrame,
  LiveServerMessage,
  Project,
  ProjectPage
} from '@study/contracts';
import { afterEach, beforeEach, expect, test } from 'vite-plus/test';

import { createTestApp } from './testing/create-test-app.ts';
import type { TestApp } from './testing/create-test-app.ts';

type Frame = LiveFrame<unknown>;

/** Collects frames by subscription and resolves waits from socket messages. */
class LiveSocket {
  readonly frames = new Map<number, Frame[]>();
  private readonly waits = new Set<() => void>();

  private constructor(private readonly socket: WebSocket) {
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(String(event.data)) as LiveServerMessage;
      const frame = wire.deserialize(message.frame as never) as Frame;

      this.frames.set(message.id, [...(this.frames.get(message.id) ?? []), frame]);

      for (const wake of this.waits) wake();
    });
  }

  static async open(url: string): Promise<LiveSocket> {
    const socket = new WebSocket(`${url.replace(/^http/, 'ws')}${livePath}`);

    await new Promise<void>((resolve, reject) => {
      socket.addEventListener('open', () => resolve(), { once: true });
      socket.addEventListener('error', () => reject(new Error('live socket failed')), {
        once: true
      });
    });

    return new LiveSocket(socket);
  }

  send(message: LiveClientMessage): void {
    this.socket.send(JSON.stringify(message));
  }

  subscribe(id: number, path: readonly string[], input: unknown): void {
    this.send({ event: 'subscribe', data: { id, path, input: wire.serialize(input) } });
  }

  until(condition: () => boolean): Promise<void> {
    if (condition()) return Promise.resolve();

    return new Promise((resolve) => {
      const wake = () => {
        if (!condition()) return;

        this.waits.delete(wake);
        resolve();
      };

      this.waits.add(wake);
    });
  }

  snapshots(id: number): unknown[] {
    return (this.frames.get(id) ?? []).flatMap((frame) =>
      frame._tag === 'Snapshot' && frame.result._tag === 'Success' ? [frame.result.success] : []
    );
  }

  close(): void {
    this.socket.close();
  }
}

let app: TestApp;

let live: LiveSocket;

beforeEach(async () => {
  app = await createTestApp({ heartbeatMs: 50, reconciliationMs: 50 });
  live = await LiveSocket.open(app.url);
});

afterEach(async () => {
  live.close();
  await app.close();
});

test('one socket carries many live queries and a mutation refreshes each dependent', async () => {
  const seed = await app.client.projects.create({ name: 'Seed' });
  const ids = Array.from({ length: 24 }, (_, index) => index);

  for (const id of ids)
    if (id % 2 === 0) live.subscribe(id, ['projects', 'list'], { limit: 50 });
    else live.subscribe(id, ['projects', 'get'], { id: seed.id });

  await live.until(() => ids.every((id) => live.snapshots(id).length === 1));
  const before = new Map(ids.map((id) => [id, live.frames.get(id)!.length]));

  await app.client.projects.rename({ id: seed.id, name: 'Renamed' });
  await live.until(() => ids.every((id) => live.snapshots(id).length >= 2));

  for (const id of ids) {
    const after = live.frames
      .get(id)!
      .slice(before.get(id))
      .filter((frame) => frame._tag !== 'Heartbeat');

    expect(after.map((frame) => frame._tag).slice(0, 2)).toStrictEqual(['Refreshing', 'Snapshot']);
    const latest = live.snapshots(id).at(-1);
    const name = id % 2 === 0 ? (latest as ProjectPage).items[0]?.name : (latest as Project).name;

    expect(name).toBe('Renamed');
  }
});

test('idle subscriptions receive heartbeats and unknown queries fail without closing the socket', async () => {
  live.subscribe(1, ['projects', 'list'], { limit: 1 });
  live.subscribe(2, ['projects', 'missing'], {});
  await live.until(() => (live.frames.get(1) ?? []).some((frame) => frame._tag === 'Heartbeat'));
  await live.until(() => (live.frames.get(2) ?? []).length > 0);

  expect(live.frames.get(2)?.[0]).toMatchObject({
    _tag: 'Snapshot',
    result: { _tag: 'Failure', failure: { kind: 'not_found' } }
  });
  live.send({ event: 'unsubscribe', data: { id: 1 } });
  live.subscribe(3, ['projects', 'list'], { limit: 1 });
  await live.until(() => live.snapshots(3).length === 1);
});
