import { expect, test } from 'vite-plus/test';

import type { SyncResult } from './database-engine.ts';
import { LibraryReplication } from './library-replication.ts';

/** An exchange the test settles by hand, so every interleaving is deterministic. */
function remote() {
  const exchanges: ReturnType<typeof Promise.withResolvers<SyncResult>>[] = [];
  let begun = Promise.withResolvers<void>();
  let refreshed = 0;
  const replication = new LibraryReplication(
    () => {
      const exchange = Promise.withResolvers<SyncResult>();

      exchanges.push(exchange);
      begun.resolve();
      begun = Promise.withResolvers<void>();

      return exchange.promise;
    },
    () => refreshed++
  );

  return {
    replication,
    get started() {
      return exchanges.length;
    },
    get refreshed() {
      return refreshed;
    },
    /** Settles the running exchange; the returned promise resolves when the next one starts. */
    settle(result: SyncResult | Error): Promise<void> {
      const next = begun.promise;
      const exchange = exchanges.at(-1)!;

      if (result instanceof Error) exchange.reject(result);
      else exchange.resolve(result);

      return next;
    }
  };
}

test('requests made during an exchange are served by exactly one more', async () => {
  const library = remote();

  library.replication.request();
  library.replication.request();
  library.replication.request();
  expect(library.started).toBe(1);

  await library.settle({ pulled: false });
  expect(library.started).toBe(2);

  void library.settle({ pulled: false });
  await library.replication.stop();
  expect(library.started).toBe(2);
});

test('only an exchange that pulled rows refreshes readers', async () => {
  const library = remote();

  library.replication.request();
  library.replication.request();
  await library.settle({ pulled: false });
  expect(library.refreshed).toBe(0);

  void library.settle({ pulled: true });
  await library.replication.stop();
  expect(library.refreshed).toBe(1);
});

test('a failed background exchange is contained and the next request runs', async () => {
  const library = remote();

  library.replication.request();
  library.replication.request();
  await library.settle(new Error('Offline'));

  void library.settle({ pulled: true });
  await library.replication.stop();
  expect(library.refreshed).toBe(1);
});

test('an awaited sync reports its failure to the caller', async () => {
  const library = remote();
  const outcome = library.replication.sync();

  void library.settle(new Error('Offline'));
  await expect(outcome).rejects.toThrow('Offline');
});

test('nothing starts once replication has stopped', async () => {
  const library = remote();

  library.replication.request();
  library.replication.request();

  const stopped = library.replication.stop();

  void library.settle({ pulled: false });
  await stopped;

  library.replication.request();
  expect(library.started).toBe(1);
});
