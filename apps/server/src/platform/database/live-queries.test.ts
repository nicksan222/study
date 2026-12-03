/** @file Verifies live read convergence, race handling and scoped reader cleanup. */

import { sql } from '@study/db';
import { test } from '@study/testing';
import { Deferred, Effect, Fiber, Result, Stream } from 'effect';
import type { Scope } from 'effect';

import { ServerContext } from './context.ts';
import { LiveQueries, liveQueriesLayer } from './live-queries.ts';

/** Live queries over a fresh database; `run` scopes each program and bounds it like a fixture wait. */
async function openLive(
  { feature, onTestFinished }: Pick<test.server.Context, 'feature' | 'onTestFinished'>,
  settings: Parameters<typeof liveQueriesLayer>[0]
) {
  const app = await feature(liveQueriesLayer(settings));

  return {
    reader: app.context,
    /** An independent connection whose commits the reader sees only through reconciliation. */
    async writer() {
      const writer = new ServerContext(await app.location.open());

      onTestFinished(() => writer.close());

      return writer;
    },
    run: <A, E>(effect: Effect.Effect<A, E, LiveQueries | Scope.Scope>) =>
      app.run(effect.pipe(Effect.scoped, Effect.timeout('3 seconds')))
  };
}

for (const hinted of [true, false]) {
  test.server.stable(
    `live snapshots converge after ${hinted ? 'hinted' : 'missed-hint'} writes`,
    async ({ feature, onTestFinished, expect }) => {
      const {
        reader,
        writer: connect,
        run
      } = await openLive({ feature, onTestFinished }, { reconciliationMs: 20 });
      const writer = hinted ? reader : await connect();

      const result = await run(
        Effect.scoped(
          Effect.gen(function* () {
            const live = yield* LiveQueries;
            const initial = yield* Deferred.make<void>();
            const fiber = yield* live
              .watch(
                ['settings'],
                Effect.sync(
                  () =>
                    reader.db.orm.get<{ n: bigint }>(
                      sql`SELECT count(*) AS n FROM preferences WHERE scope = 'test'`
                    )?.n
                )
              )
              .pipe(
                Stream.filter((frame) => frame._tag === 'Snapshot'),
                Stream.map((frame) => Result.getOrThrow(frame.result)),
                Stream.tap(() => Deferred.succeed(initial, undefined)),
                Stream.take(2),
                Stream.runCollect,
                Effect.forkChild
              );

            yield* Deferred.await(initial);
            writer.transaction(['settings'], (tx) =>
              tx.db.orm.run(sql`INSERT INTO preferences VALUES ('test', 'key', '1')`)
            );

            return yield* Fiber.join(fiber);
          })
        )
      );

      expect(result).toEqual([0n, 1n]);
    }
  );
}

test.server.stable(
  'a first reader does not reread writes committed while the registry was idle',
  async ({ feature, onTestFinished, expect }) => {
    const { reader, run } = await openLive(
      { feature, onTestFinished },
      { reconciliationMs: 60_000 }
    );
    const insert = (scope: 'settings' | 'projects', key: string) =>
      reader.transaction([scope], (tx) =>
        tx.db.orm.run(sql`INSERT INTO preferences VALUES (${scope}, ${key}, '1')`)
      );

    const result = await run(
      Effect.scoped(
        Effect.gen(function* () {
          const live = yield* LiveQueries;
          const snapshots = (
            scope: 'settings' | 'projects',
            until: bigint,
            first: Deferred.Deferred<void>
          ) =>
            live
              .watch(
                [scope],
                Effect.sync(
                  () =>
                    reader.db.orm.get<{ n: bigint }>(
                      sql`SELECT count(*) AS n FROM preferences WHERE scope = ${scope}`
                    )?.n
                )
              )
              .pipe(
                Stream.filter((frame) => frame._tag === 'Snapshot'),
                Stream.map((frame) => Result.getOrThrow(frame.result)),
                Stream.tap(() => Deferred.succeed(first, undefined)),
                Stream.takeUntil((count) => count === until),
                Stream.runCollect,
                Effect.forkChild
              );

          const settingsRead = yield* Deferred.make<void>();
          const projectsRead = yield* Deferred.make<void>();

          insert('settings', 'idle');
          const settings = yield* snapshots('settings', 2n, settingsRead);
          const projects = yield* snapshots('projects', 1n, projectsRead);

          yield* Deferred.await(settingsRead);
          yield* Deferred.await(projectsRead);

          // The unrelated commit's reread completes the reconciliation it shares with settings.
          insert('projects', 'unrelated');
          yield* Fiber.join(projects);
          insert('settings', 'live');

          return yield* Fiber.join(settings);
        })
      )
    );

    expect(result).toEqual([1n, 2n]);
  }
);

test.server.stable(
  'a write racing a composed snapshot cannot publish mixed committed state',
  async ({ feature, onTestFinished, expect }) => {
    const {
      reader,
      writer: connect,
      run
    } = await openLive({ feature, onTestFinished }, { reconciliationMs: 20 });
    const writer = await connect();

    let first = true;
    const read = Effect.gen(function* () {
      const before = reader.revisions().scopes.settings;

      if (first) {
        first = false;
        writer.transaction(['settings'], (tx) =>
          tx.db.orm.run(sql`INSERT INTO preferences VALUES ('test', 'key', '1')`)
        );
        yield* Effect.yieldNow;
      }

      return [before ?? 0n, reader.revisions().scopes.settings ?? 0n];
    });
    const result = await run(
      Effect.gen(function* () {
        const live = yield* LiveQueries;

        return yield* live.watch(['settings'], read).pipe(
          Stream.filter((frame) => frame._tag === 'Snapshot'),
          Stream.map((frame) => Result.getOrThrow(frame.result)),
          Stream.take(1),
          Stream.runCollect
        );
      })
    );

    expect(result).toEqual([[1n, 1n]]);
  }
);

test.server.stable(
  'releasing a live reader interrupts its in-flight read',
  async ({ feature, onTestFinished }) => {
    const { run } = await openLive({ feature, onTestFinished }, { reconciliationMs: 20 });

    await run(
      Effect.scoped(
        Effect.gen(function* () {
          const live = yield* LiveQueries;
          const started = yield* Deferred.make<void>();
          const stopped = yield* Deferred.make<void>();
          const read = Effect.andThen(Deferred.succeed(started, undefined), Effect.never).pipe(
            Effect.ensuring(Deferred.succeed(stopped, undefined))
          );
          const fiber = yield* live
            .watch(['settings'], read)
            .pipe(Stream.runDrain, Effect.forkChild);

          yield* Deferred.await(started);
          yield* Fiber.interrupt(fiber);
          yield* Deferred.await(stopped);
        })
      )
    );
  }
);

test.server.stable(
  'domain failure remains observed and recovers on a later committed dependency change',
  async ({ feature, onTestFinished, expect }) => {
    const { reader, run } = await openLive({ feature, onTestFinished }, { reconciliationMs: 20 });
    let available = false;

    const snapshots = await run(
      Effect.scoped(
        Effect.gen(function* () {
          const live = yield* LiveQueries;
          const failed = yield* Deferred.make<void>();
          const fiber = yield* live
            .watch(
              ['settings'],
              Effect.suspend(() =>
                available ? Effect.succeed('available') : Effect.fail('not_found')
              )
            )
            .pipe(
              Stream.filter((frame) => frame._tag === 'Snapshot'),
              Stream.tap(() => Deferred.succeed(failed, undefined)),
              Stream.take(2),
              Stream.runCollect,
              Effect.forkChild
            );

          yield* Deferred.await(failed);
          available = true;
          reader.transaction(['settings'], (tx) =>
            tx.db.orm.run(sql`INSERT INTO preferences VALUES ('test', 'key', '1')`)
          );

          return yield* Fiber.join(fiber);
        })
      )
    );

    expect(snapshots.map((frame) => frame.result)).toEqual([
      Result.fail('not_found'),
      Result.succeed('available')
    ]);
  }
);

test.server.stable(
  'shared heartbeat keeps idle streams alive without rereading snapshots',
  async ({ feature, onTestFinished, expect }) => {
    const { run } = await openLive(
      { feature, onTestFinished },
      { reconciliationMs: 10, heartbeatMs: 20 }
    );
    let reads = 0;

    const frames = await run(
      Effect.gen(function* () {
        const live = yield* LiveQueries;

        return yield* live
          .watch(
            ['settings'],
            Effect.sync(() => ++reads)
          )
          .pipe(
            Stream.filter((frame) => frame._tag !== 'Refreshing'),
            Stream.take(3),
            Stream.runCollect
          );
      })
    );

    expect(frames.map((frame) => frame._tag)).toEqual(['Snapshot', 'Heartbeat', 'Heartbeat']);
    expect(reads).toBe(1);
  }
);

test.server.stable(
  'a failed revision read emits a transient snapshot and a fresh subscription can recover',
  async ({ feature, onTestFinished, expect }) => {
    const { reader, run } = await openLive({ feature, onTestFinished }, { reconciliationMs: 20 });

    await run(
      Effect.scoped(
        Effect.gen(function* () {
          const live = yield* LiveQueries;
          const original = reader.revisions.bind(reader);

          let firstRead = true;
          const read = Effect.sync(() => {
            if (firstRead) {
              firstRead = false;
              reader.revisions = () => {
                reader.revisions = original;

                throw new Error('Temporary SQLite failure');
              };
            }

            return 7;
          });
          const failed = yield* live.watch(['settings'], read).pipe(
            Stream.filter((frame) => frame._tag === 'Snapshot'),
            Stream.take(1),
            Stream.runCollect
          );

          expect(failed[0]?.result).toMatchObject({
            _tag: 'Failure',
            failure: { kind: 'transient' }
          });
          const recovered = yield* live.watch(['settings'], Effect.succeed(7)).pipe(
            Stream.filter((frame) => frame._tag === 'Snapshot'),
            Stream.take(1),
            Stream.runCollect
          );

          expect(recovered[0]?.result).toEqual(Result.succeed(7));
        })
      )
    );
  }
);

test.server.stable(
  'slow refreshes announce waiting before the next authoritative snapshot',
  async ({ feature, onTestFinished, expect }) => {
    const { reader, run } = await openLive({ feature, onTestFinished }, { reconciliationMs: 20 });
    let reads = 0;

    await run(
      Effect.scoped(
        Effect.gen(function* () {
          const live = yield* LiveQueries;
          const initial = yield* Deferred.make<void>();
          const refreshing = yield* Deferred.make<void>();
          const finish = yield* Deferred.make<void>();
          const frames: string[] = [];
          const read = Effect.suspend(() =>
            ++reads === 1 ? Effect.succeed(1) : Effect.as(Deferred.await(finish), 2)
          );
          const fiber = yield* live.watch(['settings'], read).pipe(
            Stream.tap((frame) => {
              frames.push(frame._tag);

              if (frame._tag === 'Snapshot') return Deferred.succeed(initial, undefined);

              if (frame._tag === 'Refreshing' && frames.includes('Snapshot'))
                return Deferred.succeed(refreshing, undefined);

              return Effect.void;
            }),
            Stream.filter((frame) => frame._tag === 'Snapshot'),
            Stream.take(2),
            Stream.runCollect,
            Effect.forkChild
          );

          yield* Deferred.await(initial);
          reader.transaction(['settings'], (tx) =>
            tx.db.orm.run(sql`INSERT INTO preferences VALUES ('test', 'key', '1')`)
          );
          yield* Deferred.await(refreshing);
          expect(frames.at(-1)).toBe('Refreshing');
          yield* Deferred.succeed(finish, undefined);
          const snapshots = yield* Fiber.join(fiber);

          expect(snapshots.map((frame) => Result.getOrThrow(frame.result))).toEqual([1, 2]);
          expect(frames).toEqual(['Refreshing', 'Snapshot', 'Refreshing', 'Snapshot']);
        })
      )
    );
  }
);

test.server.stable(
  'the shared reconciler recovers a failed tick and still notices a missed hint',
  async ({ feature, onTestFinished, expect }) => {
    const {
      reader,
      writer: connect,
      run
    } = await openLive({ feature, onTestFinished }, { reconciliationMs: 20 });
    const writer = await connect();

    await run(
      Effect.scoped(
        Effect.gen(function* () {
          const live = yield* LiveQueries;
          const initial = yield* Deferred.make<void>();
          const fiber = yield* live
            .watch(
              ['settings'],
              Effect.sync(
                () =>
                  reader.db.orm.get<{ n: bigint }>(
                    sql`SELECT count(*) AS n FROM preferences WHERE scope='test'`
                  )?.n
              )
            )
            .pipe(
              Stream.filter((frame) => frame._tag === 'Snapshot'),
              Stream.tap(() => Deferred.succeed(initial, undefined)),
              Stream.take(2),
              Stream.runCollect,
              Effect.forkChild
            );

          yield* Deferred.await(initial);
          const original = reader.revisions.bind(reader);

          reader.revisions = () => {
            reader.revisions = original;

            throw new Error('One failed reconciliation tick');
          };
          writer.transaction(['settings'], (tx) =>
            tx.db.orm.run(sql`INSERT INTO preferences VALUES ('test', 'key', '1')`)
          );
          const snapshots = yield* Fiber.join(fiber);

          expect(snapshots.map((frame) => Result.getOrThrow(frame.result))).toEqual([0n, 1n]);
        })
      )
    );
  }
);
