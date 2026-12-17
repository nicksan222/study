import { expect, test } from 'vite-plus/test';

import type { SyncResult } from './database-engine.ts';
import { LibraryReplication } from './library-replication.ts';

/** An exchange the test settles by hand, so every interleaving is deterministic. */
function remote() {
  const pending: ReturnType<typeof Promise.withResolvers<SyncResult>>[] = [];
  let refreshed = 0;
  const replication = new LibraryReplication(
    () => {
      const exchange = Promise.withResolvers<SyncResult>();

      pending.push(exchange);

      return exchange.promise;
    },
    () => refreshed++
  );

  return {
    replication,
    pending,
    get refreshed() {
      return refreshed;
    },
    async settle(result: SyncResult | Error) {
      const exchange = pending.shift()!;

      if (result instanceof Error) exchange.reject(result);
      else exchange.resolve(result);

      // The replication's own continuation runs after the exchange settles.
      await exchange.promise.then(
        () => {},
        () => {}
      );
      await Promise.resolve();
      await Promise.resolve();
    }
  };
}

test('requests made during an exchange are served by exactly one more', async () => {
  const library = remote();

  library.replication.request();
  library.replication.request();
  library.replication.request();
  expect(library.pending).toHaveLength(1);

  await library.settle({ pulled: false });
  expect(library.pending).toHaveLength(1);

  await library.settle({ pulled: false });
  expect(library.pending).toHaveLength(0);
});

test('only an exchange that pulled rows refreshes readers', async () => {
  const library = remote();

  library.replication.request();
  await library.settle({ pulled: false });
  expect(library.refreshed).toBe(0);

  library.replication.request();
  await library.settle({ pulled: true });
  expect(library.refreshed).toBe(1);
});

test('a failed background exchange is contained and the next request runs', async () => {
  const library = remote();

  library.replication.request();
  await library.settle(new Error('Offline'));

  library.replication.request();
  expect(library.pending).toHaveLength(1);
  await library.settle({ pulled: true });
  expect(library.refreshed).toBe(1);
});

test('an awaited sync reports its failure to the caller', async () => {
  const library = remote();
  const outcome = library.replication.sync();

  await library.settle(new Error('Offline'));
  await expect(outcome).rejects.toThrow('Offline');
});

test('nothing starts once replication has stopped', async () => {
  const library = remote();

  library.replication.request();
  library.replication.request();
  library.replication.stop();
  await library.settle({ pulled: false });

  library.replication.request();
  expect(library.pending).toHaveLength(0);
});
