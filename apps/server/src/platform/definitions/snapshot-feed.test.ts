/** @file Verifies snapshot feeds seed, follow commit hints, recover missed hints and skip repeats. */

import { sql } from '@study/db';
import { test } from '@study/testing';
import { Effect, Fiber, Queue, Stream } from 'effect';
import { TestClock } from 'effect/testing';

import { ServerContext } from '#server/platform/database/context';
import { Database } from '#server/platform/database/database';
import { snapshotFeed } from '#server/platform/definitions/snapshot-feed';

test.server.stable(
  'a snapshot feed rereads after commits and each second, skipping unchanged snapshots',
  async ({ databases, expect }) => {
    const fixture = await databases();
    const context = new ServerContext(await fixture.open());
    const insert = (key: string) =>
      context.transaction(['settings'], (tx) =>
        tx.db.orm.run(sql`INSERT INTO preferences VALUES ('feed', ${key}, '1')`)
      );
    let reads = 0;
    const count = Effect.flatMap(Database, ({ store }) =>
      Effect.sync(() => {
        reads += 1;

        return store.db.orm.get<{ n: bigint }>(
          sql`SELECT count(*) AS n FROM preferences WHERE scope = 'feed'`
        )!.n;
      })
    );

    try {
      await Effect.runPromise(
        Effect.gen(function* () {
          const feed = yield* snapshotFeed;
          const seen = yield* Queue.unbounded<bigint>();
          const stream = yield* feed(() => count, { unchanged: (a, b) => a === b });
          const viewer = yield* stream.pipe(
            Stream.runForEach((value) => Queue.offer(seen, value)),
            Effect.forkChild
          );

          expect(yield* Queue.take(seen)).toBe(0n);

          insert('hinted');
          expect(yield* Queue.take(seen)).toBe(1n);

          // A write the hint channel never saw is still picked up by the periodic reread.
          context.db.orm.run(sql`INSERT INTO preferences VALUES ('feed', 'missed', '1')`);
          yield* TestClock.adjust('1 second');
          expect(yield* Queue.take(seen)).toBe(2n);

          const before = reads;

          yield* TestClock.adjust('1 second');
          yield* Effect.yieldNow;
          expect(reads).toBeGreaterThan(before);
          expect(yield* Queue.size(seen)).toBe(0);

          yield* Fiber.interrupt(viewer);
        }).pipe(
          Effect.provideService(Database, { store: context }),
          Effect.provide(TestClock.layer())
        )
      );
    } finally {
      context.close();
      await fixture.cleanup();
    }
  }
);
