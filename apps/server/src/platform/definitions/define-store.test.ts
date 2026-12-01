import type { StudyError } from '@study/contracts';
/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Exercises schema-checked store queries and mutations against real SQLite contexts. │
 * │ It verifies per-database binding, transaction-only mutation views, and typed operation   │
 * │ behavior.                                                                                │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Asserts: a store binds resources once per application without sharing database         │
 * │   handles; store runs decoded operations on the real database and rejects leaked         │
 * │   transaction views.                                                                     │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Uses #server/platform/database/context, #server/platform/database/database,              │
 * │ #server/platform/definitions/define-store with real SQLite and application resources;    │
 * │ fixture cleanup closes owned resources.                                                  │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import type { SourceId } from '@study/contracts';
import { eq, sql, workflow_executions } from '@study/db';
import { test } from '@study/testing';
import { Effect, Option, Schema } from 'effect';
import { Workflow, WorkflowEngine } from 'effect/workflow';

import { ServerContext } from '#server/platform/database/context';
import type { ServerTransactionContext } from '#server/platform/database/context';
import { Database } from '#server/platform/database/database';
import type { Transaction } from '#server/platform/definitions/define-store';
import {
  defineStore,
  publicationAtomic,
  storeMutation,
  storeQuery,
  transaction,
  transactionDatabase,
  useStore
} from '#server/platform/definitions/define-store';
import { withPublicationGuard } from '#server/platform/workflows/publication';

const items = defineStore({
  name: 'test/Items',
  entity: { singular: 'item', plural: 'items' },

  make: ({ db }) => ({
    queries: {
      item: storeQuery({
        input: Schema.Number,
        output: Schema.Number,
        role: 'required',
        run: (id) => Number(db.orm.get<{ n: bigint }>(sql`SELECT ${id} AS n`)!.n)
      })
    },
    mutations: {
      insert: storeMutation({
        changes: ['settings'],
        input: Schema.String,
        output: Schema.String,
        run: (value) => value
      })
    }
  })
});

test.server.stable(
  'a store binds per transaction and per application without sharing database handles',
  async ({ databases, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const first = await databases();
    const second = await databases();
    const a = new ServerContext(await first.open());
    const b = new ServerContext(await second.open());
    let bindings = 0;
    const bound = defineStore({
      name: 'test/Bound',
      entity: { singular: 'value', plural: 'values' },
      make: ({ db }) => {
        bindings++;

        return {
          queries: {
            value: storeQuery({
              role: 'required',
              input: Schema.String,
              output: Schema.String,
              run: (key) =>
                JSON.parse(
                  db.orm.get<{ value: string }>(
                    sql`SELECT value FROM preferences WHERE scope='bound' AND key=${key}`
                  )?.value ?? 'null'
                )
            })
          },
          mutations: {
            save: storeMutation({
              changes: ['settings'],
              input: Schema.String,
              output: Schema.Void,
              run: (value) => {
                db.orm.run(
                  sql`INSERT INTO preferences(scope,key,value) VALUES('bound','key',${JSON.stringify(value)})`
                );
              }
            })
          }
        };
      }
    });

    try {
      await Effect.runPromise(
        transaction((tx) => tx.store(bound).save('first')).pipe(
          Effect.provideService(Database, { store: a })
        )
      );
      await Effect.runPromise(
        transaction((tx) => tx.store(bound).save('second')).pipe(
          Effect.provideService(Database, { store: b })
        )
      );
      assert.ok(
        (await Effect.runPromise(
          Effect.runSync(useStore(bound).pipe(Effect.provideService(Database, { store: a }))).value(
            'key'
          )
        )) === 'first'
      );
      assert.ok(
        (await Effect.runPromise(
          Effect.runSync(useStore(bound).pipe(Effect.provideService(Database, { store: b }))).value(
            'key'
          )
        )) === 'second'
      );
      assert.strictEqual(bindings, 4);
    } finally {
      a.close();
      b.close();
      await first.cleanup();
      await second.cleanup();
    }
  }
);

test.server.stable(
  'store runs decoded operations on the real database and rejects leaked transaction views',
  async ({ databases, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const location = await databases();
    const context = new ServerContext(await location.open());

    try {
      assert.strictEqual(
        await Effect.runPromise(
          Effect.runSync(
            useStore(items).pipe(Effect.provideService(Database, { store: context }))
          ).item(3)
        ),
        3
      );
      let leaked: { insert(value: string): string } | undefined;

      assert.ok(
        (await Effect.runPromise(
          transaction((tx) => {
            leaked = tx.store(items);

            return leaked.insert('ok');
          }).pipe(Effect.provideService(Database, { store: context }))
        )) === 'ok'
      );
      assert.throws(() => leaked!.insert('later'), /transaction.*active/i);
    } finally {
      context.close();
      await location.cleanup();
    }
  }
);

test.server.stable(
  'transaction rolls back a write when a later step throws',
  async ({ databases, expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const location = await databases();
    const context = new ServerContext(await location.open());
    const preferences = defineStore({
      name: 'test/Preferences',
      entity: { singular: 'preference', plural: 'preferences' },

      make: ({ db }) => ({
        queries: {},
        mutations: {
          insert: storeMutation({
            changes: ['settings'],
            input: Schema.String,
            output: Schema.String,
            run: (key) => {
              db.orm.run(
                sql`INSERT INTO preferences (scope, key, value) VALUES ('test', ${key}, 'null')`
              );

              return key;
            }
          })
        }
      })
    });

    try {
      await expect(
        Effect.runPromise(
          transaction((tx) => {
            tx.store(preferences).insert('rolled-back');

            throw new Error('stop');
          }).pipe(Effect.provideService(Database, { store: context }))
        )
      ).rejects.toSatisfy(() => true);
      assert.strictEqual(
        context.db.orm.get(sql`SELECT key FROM preferences WHERE scope = 'test'`),
        undefined
      );
    } finally {
      context.close();
      await location.cleanup();
    }
  }
);

test.server.stable(
  'rejects malformed operation names and decodes inputs before executing',
  async ({ databases, expect }) => {
    const location = await databases();
    const context = new ServerContext(await location.open());

    try {
      expect(() =>
        Effect.runSync(
          useStore(
            defineStore({
              name: 'test/Bad',
              entity: { singular: 'item', plural: 'items' },

              make: () => ({
                queries: {
                  'bad-name': storeQuery({
                    input: Schema.Number,
                    output: Schema.Number,
                    role: 'required',
                    run: (id) => id
                  })
                },
                mutations: {}
              })
            })
          ).pipe(Effect.provideService(Database, { store: context }))
        )
      ).toThrow(
        expect.toSatisfy(
          (error: unknown) =>
            error instanceof Error &&
            error.cause instanceof Error &&
            error.cause instanceof TypeError
        )
      );
      await expect(
        Effect.runPromise(
          Effect.runSync(
            useStore(items).pipe(Effect.provideService(Database, { store: context }))
          ).item('bad' as never)
        )
      ).rejects.toSatisfy(() => true);
    } finally {
      context.close();
      await location.cleanup();
    }
  }
);

test.server.stable(
  'rejects asynchronous transaction results before committing',
  async ({ databases, expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const location = await databases();
    const context = new ServerContext(await location.open());

    try {
      await expect(
        Effect.runPromise(
          transaction((() => {
            context.db.orm.run(
              sql`INSERT INTO preferences (scope, key, value) VALUES ('test', 'async', 'null')`
            );

            return Promise.resolve('bad');
          }) as never).pipe(Effect.provideService(Database, { store: context }))
        )
      ).rejects.toSatisfy(() => true);
      assert.strictEqual(
        context.db.orm.get(sql`SELECT key FROM preferences WHERE scope = 'test'`),
        undefined
      );
    } finally {
      context.close();
      await location.cleanup();
    }
  }
);

test.server.stable(
  'rejects invalid roles and duplicate operation names',
  async ({ databases, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const location = await databases();
    const context = new ServerContext(await location.open());

    try {
      const op = storeQuery({
        input: Schema.Number,
        output: Schema.Number,
        role: 'required',
        run: (id) => id
      });

      assert.throws(() =>
        Effect.runSync(
          useStore(
            defineStore({
              name: 'test/Bad',
              entity: { singular: 'item', plural: 'items' },

              make: () => ({ queries: { items: { ...op, role: 'other' } as never }, mutations: {} })
            })
          ).pipe(Effect.provideService(Database, { store: context }))
        )
      );
      assert.throws(() =>
        Effect.runSync(
          useStore(
            defineStore({
              name: 'test/Bad',
              entity: { singular: 'item', plural: 'items' },

              make: () => ({
                queries: { item: op },
                mutations: {
                  item: storeMutation({
                    changes: ['settings'],
                    input: Schema.Number,
                    output: Schema.Number,
                    run: (id) => id
                  })
                }
              })
            })
          ).pipe(Effect.provideService(Database, { store: context }))
        )
      );
    } finally {
      context.close();
      await location.cleanup();
    }
  }
);

test.server.stable(
  'rejects asynchronous mutation values even with permissive output and rolls back',
  async ({ databases, expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const location = await databases();
    const context = new ServerContext(await location.open());
    const store = defineStore({
      name: 'test/Async',
      entity: { singular: 'item', plural: 'items' },

      make: ({ db }) => ({
        queries: {},
        mutations: {
          insert: storeMutation({
            changes: ['settings'],
            input: Schema.String,
            output: Schema.Unknown,
            run: (value) => {
              db.orm.run(
                sql`INSERT INTO preferences (scope, key, value) VALUES ('test', ${value}, 'null')`
              );

              return Promise.resolve(value);
            }
          })
        }
      })
    });

    try {
      await expect(
        Effect.runPromise(
          transaction((tx) => tx.store(store).insert('bad')).pipe(
            Effect.provideService(Database, { store: context })
          )
        )
      ).rejects.toSatisfy(() => true);
      assert.strictEqual(
        context.db.orm.get(sql`SELECT key FROM preferences WHERE scope = 'test'`),
        undefined
      );
    } finally {
      context.close();
      await location.cleanup();
    }
  }
);

function transactionTypeAssertions(context: ServerContext) {
  // @ts-expect-error transaction callbacks cannot return a Promise
  transaction(() => Promise.resolve(1)).pipe(Effect.provideService(Database, { store: context }));
  // @ts-expect-error transaction callbacks cannot return an Effect
  transaction(() => Effect.succeed(1)).pipe(Effect.provideService(Database, { store: context }));
}

void transactionTypeAssertions;

test.server.stable(
  'transaction steps inherit the transaction span and emit safe timing',
  async ({ databases, expect }) => {
    const { Context, Logger, Option, References, Tracer } = await import('effect');
    const location = await databases();
    const context = new ServerContext(await location.open());
    const entries: { annotations: unknown; span: unknown }[] = [];
    const logger = Logger.make((entry) => {
      entries.push({
        annotations: entry.fiber.getRef(References.CurrentLogAnnotations),
        span: Option.map(Context.getOption(entry.fiber.context, Tracer.ParentSpan), (span) =>
          span._tag === 'Span' ? span.name : 'external'
        )
      });
    });

    try {
      await Effect.runPromise(
        transaction((tx) => tx.store(items).insert('secret input'))
          .pipe(Effect.provideService(Database, { store: context }))
          .pipe(
            Effect.annotateLogs({ requestId: 'request', token: 'secret token' }),
            Effect.provide(Logger.layer([logger])),
            Effect.provideService(References.MinimumLogLevel, 'Debug')
          )
      );
      const serialized = JSON.stringify(entries);

      expect(serialized).toMatch(/test\/Items.insert/);
      expect(serialized).toMatch(/durationMs/);
      expect(serialized).toMatch(/request/);
      expect(serialized).not.toMatch(/secret/);
    } finally {
      context.close();
      await location.cleanup();
    }
  }
);

test.server.stable(
  'collection queries enforce cardinality even with a permissive schema',
  async ({ databases, expect }) => {
    const store = defineStore({
      name: 'test/Collection',
      entity: { singular: 'item', plural: 'items' },

      make: () => ({
        queries: {
          items: storeQuery({
            role: 'collection',
            input: Schema.Struct({ limit: Schema.Number }),
            output: Schema.Unknown,
            run: () => 'not a collection'
          })
        },
        mutations: {}
      })
    });
    const location = await databases();
    const context = new ServerContext(await location.open());

    try {
      await expect(
        Effect.runPromise(
          Effect.runSync(
            useStore(store).pipe(Effect.provideService(Database, { store: context }))
          ).items({ limit: 1 })
        )
      ).rejects.toSatisfy(() => true);
    } finally {
      context.close();
      await location.cleanup();
    }
  }
);

test.server.stable(
  'bounded pages are native query results and oversized arrays or pages are rejected',
  async ({ databases, expect }) => {
    let result: unknown = { items: [1], next: null };
    const store = defineStore({
      name: 'test/Pages',
      entity: { singular: 'item', plural: 'items' },

      make: () => ({
        queries: {
          matchingItems: storeQuery({
            role: 'collection',
            input: Schema.Struct({ limit: Schema.Int }),
            output: Schema.Unknown,
            run: () => result
          })
        },
        mutations: {}
      })
    });
    const location = await databases();
    const context = new ServerContext(await location.open());

    try {
      expect(
        await Effect.runPromise(
          Effect.runSync(
            useStore(store).pipe(Effect.provideService(Database, { store: context }))
          ).matchingItems({ limit: 1 })
        )
      ).toStrictEqual(result);

      for (const value of [[1, 2], { items: [1, 2], nextCursor: null }, { items: [1] }]) {
        result = value;
        await expect(
          Effect.runPromise(
            Effect.runSync(
              useStore(store).pipe(Effect.provideService(Database, { store: context }))
            ).matchingItems({ limit: 1 })
          )
        ).rejects.toSatisfy(() => true);
      }
    } finally {
      context.close();
      await location.cleanup();
    }
  }
);

test.server.stable(
  'required queries normalize a typed missing row without non-null assertions',
  async ({ databases, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const missing = defineStore({
      name: 'test/MissingItem',
      entity: { singular: 'item', plural: 'items' },

      make: ({ db }) => ({
        queries: {
          item: storeQuery({
            role: 'required',
            input: Schema.Number,
            output: Schema.Number,
            run: (id) => {
              const row = db.orm.get<{ n: bigint }>(sql`SELECT ${id} AS n WHERE 0`);

              return row ? Number(row.n) : null;
            }
          })
        },
        mutations: {}
      })
    });
    const location = await databases();
    const context = new ServerContext(await location.open());

    try {
      const read: Effect.Effect<number, StudyError> = Effect.runSync(
        useStore(missing).pipe(Effect.provideService(Database, { store: context }))
      ).item(1);

      assert.ok((await Effect.runPromise(Effect.flip(read))).kind === 'not_found');
    } finally {
      context.close();
      await location.cleanup();
    }
  }
);

test.server.stable(
  'store selection resolves Database only at execution and exposes only reads',
  async ({ databases, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const first = await databases();
    const second = await databases();
    const a = new ServerContext(await first.open());
    const b = new ServerContext(await second.open());
    const read = useStore(items);
    const write = transaction((tx) => tx.store(items).insert('selected'));

    try {
      const left = await Effect.runPromise(
        read.pipe(Effect.provideService(Database, { store: a }))
      );
      const right = await Effect.runPromise(
        read.pipe(Effect.provideService(Database, { store: b }))
      );

      assert.strictEqual(await Effect.runPromise(left.item(7)), 7);
      assert.strictEqual(await Effect.runPromise(right.item(9)), 9);
      assert.ok('insert' in left === false);
      assert.ok(
        (await Effect.runPromise(write.pipe(Effect.provideService(Database, { store: a })))) ===
          'selected'
      );
      assert.ok(
        (await Effect.runPromise(write.pipe(Effect.provideService(Database, { store: b })))) ===
          'selected'
      );
      assert.ok('make' in items === false);
      assert.ok('key' in items === false);
      assert.ok('layer' in items === false);
    } finally {
      a.close();
      b.close();
      await first.cleanup();
      await second.cleanup();
    }
  }
);

test.server.stable(
  'a reusable read and write effect select each provided SQLite database',
  async ({ databases, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const first = await databases(),
      second = await databases();
    const a = new ServerContext(await first.open()),
      b = new ServerContext(await second.open());
    const store = defineStore({
      name: 'test/LazyDatabase',
      entity: { singular: 'value', plural: 'values' },
      make: ({ db }) => ({
        queries: {
          value: storeQuery({
            role: 'required',
            input: Schema.Void,
            output: Schema.String,
            run: () => {
              const row = db.orm.get<{ value: string }>(
                sql`SELECT value FROM preferences WHERE scope='lazy'`
              );

              return row ? JSON.parse(row.value) : undefined;
            }
          })
        },
        mutations: {
          save: storeMutation({
            changes: ['settings'],
            input: Schema.String,
            output: Schema.Void,
            run: (value) => {
              db.orm.run(
                sql`INSERT INTO preferences(scope,key,value) VALUES('lazy','key',${JSON.stringify(value)})`
              );
            }
          })
        }
      })
    });
    const write = (value: string) => transaction((tx) => tx.store(store).save(value));
    const read = useStore(store).pipe(Effect.flatMap((view) => view.value(undefined)));

    try {
      await Effect.runPromise(write('left').pipe(Effect.provideService(Database, { store: a })));
      await Effect.runPromise(write('right').pipe(Effect.provideService(Database, { store: b })));
      assert.ok(
        (await Effect.runPromise(read.pipe(Effect.provideService(Database, { store: a })))) ===
          'left'
      );
      assert.ok(
        (await Effect.runPromise(read.pipe(Effect.provideService(Database, { store: b })))) ===
          'right'
      );
    } finally {
      a.close();
      b.close();
      await first.cleanup();
      await second.cleanup();
    }
  }
);

test.server.stable(
  'events use the database clock, roll back with state, and reject escaped emitters',
  async ({ databases, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const { Clock } = await import('effect');
    const { TestClock } = await import('effect/testing');
    const location = await databases();

    await Effect.runPromise(
      Effect.gen(function* () {
        yield* TestClock.setTime(123_456);
        const context = new ServerContext(
          yield* Effect.promise(() => location.open()),
          yield* Clock.Clock
        );
        const event = {
          type: 'SourceDeleted' as const,
          eventId: 'outbox-atomic',
          causationId: null,
          correlationId: 'outbox-atomic',
          inputVersion: 1,
          depth: 0,
          sourceId: 1n as SourceId
        };
        let escaped: Transaction | undefined;
        const run = <A, E>(effect: Effect.Effect<A, E, Database>) =>
          effect.pipe(Effect.provideService(Database, { store: context }));

        try {
          yield* Effect.flip(
            run(
              transaction((tx) => {
                tx.emit(event);
                context.db.orm.run(
                  sql`INSERT INTO preferences(scope,key,value) VALUES('atomic','key','null')`
                );

                throw new Error('rollback');
              })
            )
          );
          assert.strictEqual(
            context.db.orm.get(
              sql`SELECT event_id FROM workflow_events WHERE event_id='outbox-atomic'`
            ),
            undefined
          );
          assert.strictEqual(
            context.db.orm.get(sql`SELECT key FROM preferences WHERE scope='atomic'`),
            undefined
          );
          yield* run(
            transaction((tx) => {
              escaped = tx;
              tx.emit(event);
            })
          );
          assert.strictEqual(
            context.db.orm.get<{ created_at: bigint }>(
              sql`SELECT created_at FROM workflow_events WHERE event_id='outbox-atomic'`
            )?.created_at,
            123_456n
          );
          assert.throws(() => escaped!.emit({ ...event, eventId: 'escaped' }), /no longer active/);
          assert.throws(() => escaped!.store(items), /no longer active/);
        } finally {
          context.close();
        }
      }).pipe(Effect.provide(TestClock.layer()))
    );
    await location.cleanup();
  }
);

test.server.stable(
  'nested transactions use SQLite savepoints and expire only their own operations',
  async ({ databases, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;

    const location = await databases();
    const context = new ServerContext(await location.open());
    const store = defineStore({
      name: 'test/Nested',
      entity: { singular: 'item', plural: 'items' },
      make: ({ db }) => ({
        queries: {},
        mutations: {
          save: storeMutation({
            changes: ['settings'],
            input: Schema.String,
            output: Schema.Void,
            run: (key) => {
              db.orm.run(
                sql`INSERT INTO preferences(scope,key,value) VALUES('nested',${key},'null')`
              );
            }
          })
        }
      })
    });
    const provide = <A, E>(effect: Effect.Effect<A, E, Database>) =>
      effect.pipe(Effect.provideService(Database, { store: context }));
    let inner: { save(key: string): void } | undefined;

    try {
      await Effect.runPromise(
        provide(
          transaction((outer) => {
            const view = outer.store(store);

            view.save('before');
            const rollback = (tx: typeof outer) => {
              inner = tx.store(store);
              inner.save('rolled-back');

              throw new Error('inner rollback');
            };

            assert.throws(() => outer.transaction(rollback), /inner rollback/);
            assert.throws(() => inner!.save('escaped'), /no longer active/);
            view.save('after');
          })
        )
      );
      expect(
        context.db.orm
          .all<{ key: string }>(sql`SELECT key FROM preferences WHERE scope='nested' ORDER BY key`)
          .map((row) => row.key)
      ).toStrictEqual(['after', 'before']);
    } finally {
      context.close();
      await location.cleanup();
    }
  }
);

function canonicalStoreTypeAssertions() {
  const reads: Effect.Effect<
    { item(input: number): Effect.Effect<number, StudyError> },
    StudyError,
    Database
  > = useStore(items);
  const writes: Effect.Effect<string, StudyError, Database> = transaction((tx) =>
    tx.store(items).insert('value')
  );

  void reads;
  void writes;
  // @ts-expect-error Database remains required at execution.
  const missingDatabase: Effect.Effect<string, StudyError> = transaction((tx) =>
    tx.store(items).insert('value')
  );

  void missingDatabase;
  useStore(items).pipe(
    Effect.map((view) => {
      // @ts-expect-error Read views never expose mutations.
      view.insert('value');
    })
  );
  // @ts-expect-error Public store construction is private.
  void items.make;
  // @ts-expect-error Store service keys are private.
  void items.key;
  // @ts-expect-error Store layers are private.
  void items.layer;
  defineStore({
    name: 'test/BrandedQuery',
    entity: { singular: 'item', plural: 'items' },
    make: () => ({
      queries: {
        // @ts-expect-error Mutations cannot be used as queries.
        item: storeMutation({
          changes: ['settings'],
          input: Schema.Number,
          output: Schema.Number,
          run: (n) => n
        })
      },
      mutations: {}
    })
  });
  defineStore({
    name: 'test/BrandedMutation',
    entity: { singular: 'item', plural: 'items' },
    make: () => ({
      queries: {},
      mutations: {
        // @ts-expect-error Queries cannot be used as mutations.
        item: storeQuery({
          role: 'required',
          input: Schema.Number,
          output: Schema.Number,
          run: (n) => n
        })
      }
    })
  });
}

void canonicalStoreTypeAssertions;

test.server.stable(
  'unbranded and role-swapped operation descriptors fail at binding',
  async ({ databases, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;

    const location = await databases();
    const context = new ServerContext(await location.open());
    const query = storeQuery({
      role: 'required',
      input: Schema.Number,
      output: Schema.Number,
      run: (n) => n
    });
    const mutation = storeMutation({
      changes: ['settings'],
      input: Schema.Number,
      output: Schema.Number,
      run: (n) => n
    });

    try {
      for (const definitions of [
        { queries: { item: mutation }, mutations: {} },
        { queries: {}, mutations: { save: query } },
        {
          queries: {
            item: {
              role: 'required',
              input: Schema.Number,
              output: Schema.Number,
              run: (n: number) => n
            }
          },
          mutations: {}
        },
        {
          queries: {},
          mutations: {
            save: { input: Schema.Number, output: Schema.Number, run: (n: number) => n }
          }
        }
      ]) {
        const invalid = defineStore({
          name: 'test/InvalidBrand',
          entity: { singular: 'item', plural: 'items' },
          make: () => definitions as never
        });
        const error = await Effect.runPromise(
          useStore(invalid).pipe(Effect.provideService(Database, { store: context }), Effect.flip)
        );

        assert.ok(error.kind === 'internal');
        expect(String(error.cause)).toMatch(/require store(Query|Mutation) descriptors/);
      }
    } finally {
      context.close();
      await location.cleanup();
    }
  }
);

test.server.stable(
  'async callbacks are rejected before their continuation can escape the transaction',
  async ({ databases, expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const location = await databases();
    const context = new ServerContext(await location.open());
    let entered = false;

    try {
      await expect(
        Effect.runPromise(
          transaction((async () => {
            entered = true;
            await Promise.resolve();
            context.db.orm.run(
              sql`INSERT INTO preferences(scope,key,value) VALUES('escaped-async','key','null')`
            );

            return 'invalid';
          }) as never).pipe(Effect.provideService(Database, { store: context }))
        )
      ).rejects.toSatisfy(() => true);
      await Promise.resolve();
      assert.ok(entered === false);
      assert.strictEqual(
        context.db.orm.get(sql`SELECT key FROM preferences WHERE scope='escaped-async'`),
        undefined
      );
    } finally {
      context.close();
      await location.cleanup();
    }
  }
);

for (const [role, name] of [
  ['required', 'selection'],
  ['optional', 'existing']
] as const)
  test.server.stable(
    'allows multiple descriptive ' + role + ' reads in one store',
    async ({ databases, expect }) => {
      const location = await databases();
      const context = new ServerContext(await location.open());
      const operation =
        role === 'required'
          ? storeQuery({
              role,
              input: Schema.Number,
              output: Schema.Number,
              run: (id) => id
            })
          : storeQuery({
              role,
              input: Schema.Number,
              output: Schema.Option(Schema.Number),
              run: (id) => Option.some(id)
            });
      const descriptive = defineStore({
        name: 'test/DescriptiveReads',
        entity: { singular: 'item', plural: 'items' },
        make: () => ({ queries: { [name]: operation, anotherQuery: operation }, mutations: {} })
      });

      try {
        const bound = await Effect.runPromise(
          useStore(descriptive).pipe(Effect.provideService(Database, { store: context }))
        );

        const expected = role === 'required' ? 42 : Option.some(42);

        expect(await Effect.runPromise(bound[name](42))).toStrictEqual(expected);
        expect(await Effect.runPromise(bound.anotherQuery(42))).toStrictEqual(expected);
        expect(
          await Effect.runPromise(
            transaction((tx) => tx.store(descriptive)[name](42)).pipe(
              Effect.provideService(Database, { store: context })
            )
          )
        ).toStrictEqual(expected);
      } finally {
        context.close();
        await location.cleanup();
      }
    }
  );

test.server.stable(
  'transaction ownership does not expose the root database after expiry',
  async ({ databases, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const location = await databases();
    const context = new ServerContext(await location.open());
    let escaped: ServerTransactionContext | undefined;

    try {
      context.transaction(['settings'], (scope) => {
        escaped = scope;
      });
      assert.strictEqual(typeof escaped!.transactionOwner, 'symbol');
      assert.strictEqual('owner' in escaped!, false);
      assert.throws(() => escaped!.db.orm, /transaction scope has ended/);
    } finally {
      context.close();
      await location.cleanup();
    }
  }
);

/** Compile-time boundaries prevent a store writer from omitting or inventing dependency changes. */
function invalidChangeDeclarations() {
  const base = { input: Schema.Void, output: Schema.Void, run: () => undefined };

  // @ts-expect-error every store mutation declares its committed dependency scopes
  storeMutation(base);
  // @ts-expect-error store writes cannot declare an empty change set
  storeMutation({ ...base, changes: [] });
  // @ts-expect-error scopes come from the canonical dependency contract
  storeMutation({ ...base, changes: ['not-a-scope'] });
}

void invalidChangeDeclarations;

test.server.stable(
  'publication operations commit only while the execution holds publication',
  async ({ databases, expect }) => {
    const location = await databases();
    const context = new ServerContext(await location.open());
    const workflow = Workflow.make('publication-atomic-test', {
      payload: { id: Schema.String },
      idempotencyKey: ({ id }) => id
    });
    const publish = publicationAtomic((tx, key: string, value: string) => {
      transactionDatabase(tx).orm.run(
        sql`INSERT INTO preferences(scope,key,value) VALUES('publication',${key},${value})`
      );

      return key;
    });
    const run = (key: string) =>
      withPublicationGuard(context, publish(key, 'null')).pipe(
        Effect.provideService(Database, { store: context }),
        Effect.provideService(
          WorkflowEngine.WorkflowInstance,
          WorkflowEngine.WorkflowInstance.initial(workflow, 'publication')
        )
      );
    const stored = (key: string) =>
      context.db.orm.get(sql`SELECT key FROM preferences WHERE scope='publication' AND key=${key}`);

    try {
      context.db.orm
        .insert(workflow_executions)
        .values({
          execution_id: 'publication',
          workflow_tag: workflow._tag,
          version: 1,
          payload: '{}',
          status: 'running',
          created_at: 0n,
          updated_at: 0n
        })
        .run();

      expect(await Effect.runPromise(run('held'))).toBe('held');
      expect(stored('held')).toEqual({ key: 'held' });

      context.db.orm
        .update(workflow_executions)
        .set({ cancellation_mode: 'safe', status: 'cancelling' })
        .where(eq(workflow_executions.execution_id, 'publication'))
        .run();
      const failure = await Effect.runPromise(Effect.flip(run('fenced')));

      expect(failure.kind).toBe('cancelled');
      expect(stored('fenced')).toBeUndefined();
    } finally {
      context.close();
      await location.cleanup();
    }
  }
);
