import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, expect, test } from 'vite-plus/test';

import type { LibraryStatus } from '#api/library-status';

import { LibraryStatusListener } from './library-status-listener.ts';
import { WebLockOwnershipService } from './web-lock-ownership.service.ts';

type Grant = (lock: object | null) => unknown;

/** The exclusive, first-come part of the Web Locks API, which Bun does not provide. */
class TabLocks {
  private readonly tails = new Map<string, Promise<unknown>>();

  async request(name: string, options: LockOptions, grant: Grant): Promise<unknown> {
    const tail = this.tails.get(name);

    if (tail && options.ifAvailable) return grant(null);

    const turn = (tail ?? Promise.resolve()).then(() => grant({ name }));

    this.tails.set(name, turn);
    await turn;

    if (this.tails.get(name) === turn) this.tails.delete(name);

    return undefined;
  }
}

beforeEach(() => {
  Object.defineProperty(navigator, 'locks', { value: new TabLocks(), configurable: true });
});

afterEach(() => {
  Reflect.deleteProperty(navigator, 'locks');
});

/** One tab's ownership service, with the statuses it reported. */
async function openTab() {
  const statuses: LibraryStatus[] = [];
  const waiting = Promise.withResolvers<void>();
  const listener: LibraryStatusListener = {
    changed(status) {
      statuses.push(status);

      if (status === 'waiting') waiting.resolve();
    }
  };
  const module = await Test.createTestingModule({
    providers: [WebLockOwnershipService, { provide: LibraryStatusListener, useValue: listener }]
  }).compile();

  return { ownership: module.get(WebLockOwnershipService), statuses, waiting: waiting.promise };
}

test('a second tab says it is waiting and takes over when the first lets go', async () => {
  const first = await openTab();
  const second = await openTab();
  const lease = await first.ownership.acquire('/library.db');
  const next = second.ownership.acquire('/library.db');

  await second.waiting;
  expect(second.statuses).toStrictEqual(['waiting']);

  await lease.release();
  const taken = await next;

  expect(second.statuses).toStrictEqual(['waiting', 'ready']);
  expect(first.statuses).toStrictEqual([]);
  await taken.release();
});

test('other libraries and memory databases never wait', async () => {
  const first = await openTab();
  const second = await openTab();

  await first.ownership.acquire('/library.db');
  await first.ownership.acquire(':memory:');
  await second.ownership.acquire('/other.db');
  await second.ownership.acquire(':memory:');

  expect(second.statuses).toStrictEqual([]);
});
