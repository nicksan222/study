/** @file Exercises schema-checked store queries and mutations against real SQLite contexts. It verifies per-database binding, transaction-only mutation views, and typed operation behavior. */

import type { StudyError } from '@study/contracts';
import type { SourceId } from '@study/contracts';
import { eq, sql, workflow_executions } from '@study/db';
import type { Db } from '@study/db';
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

/** Open a context on each of `count` fresh databases for `use`, then close every context. */
async function withContexts(
  databases: () => Promise<{ open(): Promise<Db> }>,
  use: (...contexts: ServerContext[]) => Promise<void>,
  count = 1
) {
  const contexts: ServerContext[] = [];

  try {
    for (let index = 0; index < count; index++)
      contexts.push(new ServerContext(await (await databases()).open()));

    await use(...contexts);
  } finally {
    for (const context of contexts) context.close();
  }
}

function run<A, E>(context: ServerContext, effect: Effect.Effect<A, E, Database>) {
  return Effect.runPromise(effect.pipe(Effect.provideService(Database, { store: context })));
}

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

const preferences = defineStore({
  name: 'test/Preferences',
  entity: { singular: 'preference', plural: 'preferences' },

  make: ({ db }) => {
    const insert = (key: string) =>
      db.orm.run(sql`INSERT INTO preferences (scope, key, value) VALUES ('test', ${key}, 'null')`);

    return {
      queries: {},
      mutations: {
        insert: storeMutation({
          changes: ['settings'],
          input: Schema.String,
          output: Schema.String,
          run: (key) => {
            insert(key);

            return key;
          }
        }),
        insertLater: storeMutation({
          changes: ['settings'],
          input: Schema.String,
          output: Schema.Unknown,
          run: (key) => {
            insert(key);

            return Promise.resolve(key);
          }
        })
      }
    };
  }
});

test.server.stable(
  'reusable store effects bind per transaction and per database, exposing only reads',
  async ({ databases, expect }) => {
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
              input: Schema.Void,
              output: Schema.String,
              run: () =>
                JSON.parse(
                  db.orm.get<{ value: string }>(
                    sql`SELECT value FROM preferences WHERE scope='bound'`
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
    const write = (value: string) => transaction((tx) => tx.store(bound).save(value));
    const read = useStore(bound);

    await withContexts(
      databases,
      async (a, b) => {
        await run(a, write('left'));
        await run(b, write('right'));
        const left = await run(a, read);

        expect(await Effect.runPromise(left.value(undefined))).toBe('left');
        expect(
          await run(
            b,
            Effect.flatMap(read, (view) => view.value(undefined))
          )
        ).toBe('right');
        expect(bindings).toBe(4);
        expect('save' in left).toBe(false);
        expect(['make', 'key', 'layer'].filter((member) => member in bound)).toStrictEqual([]);
      },
      2
    );
  }
);

test.server.stable(
  'store decodes inputs, runs operations on the real database and rejects leaked transaction views',
  async ({ databases, expect }) => {
    await withContexts(databases, async (context) => {
      const view = await run(context, useStore(items));
      let leaked: { insert(value: string): string } | undefined;

      expect(await Effect.runPromise(view.item(3))).toBe(3);
      expect((await Effect.runPromise(Effect.flip(view.item('bad' as never)))).kind).toBe(
        'invalid_input'
      );
      expect(
        await run(
          context,
          transaction((tx) => {
            leaked = tx.store(items);

            return leaked.insert('ok');
          })
        )
      ).toBe('ok');
      expect(() => leaked!.insert('later')).toThrow(/transaction.*active/i);
    });
  }
);

test.server.stable(
  'a transaction rolls back when it throws or does not complete synchronously',
  async ({ databases, expect }) => {
    let entered = false;
    const failures: Record<string, (tx: Transaction) => unknown> = {
      'a later step throws': (tx) => {
        tx.store(preferences).insert('thrown');

        throw new Error('stop');
      },
      'the callback returns a Promise': (tx) =>
        Promise.resolve(tx.store(preferences).insert('result')),
      'a mutation returns a Promise despite a permissive output': (tx) =>
        tx.store(preferences).insertLater('value'),
      // The callback is rejected before its body, so no continuation can escape the transaction.
      'the callback is async': async (tx) => {
        entered = true;
        await Promise.resolve();
        tx.store(preferences).insert('escaped');
      }
    };

    await withContexts(databases, async (context) => {
      for (const [failure, work] of Object.entries(failures)) {
        await expect(run(context, transaction(work as never)), failure).rejects.toBeDefined();
        await Promise.resolve();
        expect(
          context.db.orm.get(sql`SELECT key FROM preferences WHERE scope = 'test'`),
          failure
        ).toBeUndefined();
      }
    });
    expect(entered).toBe(false);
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
  'binding rejects malformed, duplicate and mis-branded operation descriptors',
  async ({ databases, expect }) => {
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
    const { input, output, run: plain } = query;
    const invalid: [RegExp, { queries: object; mutations: object }][] = [
      [/Invalid store operation bad-name/, { queries: { 'bad-name': query }, mutations: {} }],
      [
        /Invalid query role other/,
        { queries: { item: { ...query, role: 'other' } }, mutations: {} }
      ],
      [/Duplicate operation item/, { queries: { item: query }, mutations: { item: mutation } }],
      [/Queries require storeQuery/, { queries: { item: mutation }, mutations: {} }],
      [/Mutations require storeMutation/, { queries: {}, mutations: { save: query } }],
      [
        /Queries require storeQuery/,
        { queries: { item: { role: 'required', input, output, run: plain } }, mutations: {} }
      ],
      [
        /Mutations require storeMutation/,
        { queries: {}, mutations: { save: { input, output, run: plain } } }
      ]
    ];

    await withContexts(databases, async (context) => {
      for (const [message, definitions] of invalid) {
        const store = defineStore({
          name: 'test/Invalid',
          entity: { singular: 'item', plural: 'items' },
          make: () => definitions as never
        });
        const error = await run(context, Effect.flip(useStore(store)));

        expect(error.kind).toBe('internal');
        expect(error.cause).toBeInstanceOf(TypeError);
        expect(String(error.cause)).toMatch(message);
      }
    });
  }
);

test.server.stable(
  'collection queries return bounded pages and reject other values even with a permissive schema',
  async ({ databases, expect }) => {
    let result: unknown;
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

    await withContexts(databases, async (context) => {
      const page = (value: unknown) => {
        result = value;

        return run(
          context,
          Effect.flatMap(useStore(store), (view) => view.matchingItems({ limit: 1 }))
        );
      };

      expect(await page({ items: [1], next: null })).toStrictEqual({ items: [1], next: null });

      for (const value of [
        'not a collection',
        [1, 2],
        { items: [1, 2], nextCursor: null },
        { items: [1] }
      ])
        await expect(page(value), JSON.stringify(value)).rejects.toBeDefined();
    });
  }
);

test.server.stable(
  'required queries normalize a typed missing row without non-null assertions',
  async ({ databases, expect }) => {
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

    await withContexts(databases, async (context) => {
      const read: Effect.Effect<number, StudyError> = (await run(context, useStore(missing))).item(
        1
      );

      expect((await Effect.runPromise(Effect.flip(read))).kind).toBe('not_found');
    });
  }
);

for (const [role, name] of [
  ['required', 'selection'],
  ['optional', 'existing']
] as const)
  test.server.stable(
    'allows multiple descriptive ' + role + ' reads in one store',
    async ({ databases, expect }) => {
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
      const expected = role === 'required' ? 42 : Option.some(42);

      await withContexts(databases, async (context) => {
        const bound = await run(context, useStore(descriptive));

        expect(await Effect.runPromise(bound[name](42))).toStrictEqual(expected);
        expect(await Effect.runPromise(bound.anotherQuery(42))).toStrictEqual(expected);
        expect(
          await run(
            context,
            transaction((tx) => tx.store(descriptive)[name](42))
          )
        ).toStrictEqual(expected);
      });
    }
  );

test.server.stable(
  'transaction steps inherit the transaction span and emit safe timing',
  async ({ databases, expect }) => {
    const { Context, Logger, References, Tracer } = await import('effect');
    const entries: { annotations: unknown; span: unknown }[] = [];
    const logger = Logger.make((entry) => {
      entries.push({
        annotations: entry.fiber.getRef(References.CurrentLogAnnotations),
        span: Option.map(Context.getOption(entry.fiber.context, Tracer.ParentSpan), (span) =>
          span._tag === 'Span' ? span.name : 'external'
        )
      });
    });

    await withContexts(databases, async (context) => {
      await run(
        context,
        transaction((tx) => tx.store(items).insert('secret input')).pipe(
          Effect.annotateLogs({ requestId: 'request', token: 'secret token' }),
          Effect.provide(Logger.layer([logger])),
          Effect.provideService(References.MinimumLogLevel, 'Debug')
        )
      );
    });
    const serialized = JSON.stringify(entries);

    expect(serialized).toMatch(/test\/Items.insert/);
    expect(serialized).toMatch(/durationMs/);
    expect(serialized).toMatch(/request/);
    expect(serialized).not.toMatch(/secret/);
  }
);

test.server.stable(
  'events use the database clock, roll back with state, and reject escaped emitters',
  async ({ databases, expect }) => {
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
        const provide = <A, E>(effect: Effect.Effect<A, E, Database>) =>
          effect.pipe(Effect.provideService(Database, { store: context }));

        try {
          yield* Effect.flip(
            provide(
              transaction((tx) => {
                tx.emit(event);
                context.db.orm.run(
                  sql`INSERT INTO preferences(scope,key,value) VALUES('atomic','key','null')`
                );

                throw new Error('rollback');
              })
            )
          );
          expect(
            context.db.orm.get(
              sql`SELECT event_id FROM workflow_events WHERE event_id='outbox-atomic'`
            )
          ).toBeUndefined();
          expect(
            context.db.orm.get(sql`SELECT key FROM preferences WHERE scope='atomic'`)
          ).toBeUndefined();
          yield* provide(
            transaction((tx) => {
              escaped = tx;
              tx.emit(event);
            })
          );
          expect(
            context.db.orm.get<{ created_at: bigint }>(
              sql`SELECT created_at FROM workflow_events WHERE event_id='outbox-atomic'`
            )?.created_at
          ).toBe(123_456n);
          expect(() => escaped!.emit({ ...event, eventId: 'escaped' })).toThrow(/no longer active/);
          expect(() => escaped!.store(items)).toThrow(/no longer active/);
        } finally {
          context.close();
        }
      }).pipe(Effect.provide(TestClock.layer()))
    );
  }
);

/** What `attempt` threw, if anything. */
function thrown(attempt: () => unknown) {
  try {
    attempt();
  } catch (error) {
    return error;
  }
}

/** Insert through a nested transaction that rolls back, then reuse its expired view. */
function rolledBack(outer: Transaction) {
  let inner: { insert(key: string): string } | undefined;
  const failure = thrown(() =>
    outer.transaction((tx) => {
      inner = tx.store(preferences);
      inner.insert('rolled-back');

      throw new Error('inner rollback');
    })
  );

  return { failure, escaped: thrown(() => inner!.insert('escaped')) };
}

test.server.stable(
  'nested transactions use SQLite savepoints and expire only their own operations',
  async ({ databases, expect }) => {
    await withContexts(databases, async (context) => {
      await run(
        context,
        transaction((outer) => {
          const view = outer.store(preferences);

          view.insert('before');
          const { failure, escaped } = rolledBack(outer);

          expect(failure).toMatchObject({ message: 'inner rollback' });
          expect(escaped).toMatchObject({ message: expect.stringMatching(/no longer active/) });
          view.insert('after');
        })
      );
      expect(
        context.db.orm
          .all<{ key: string }>(sql`SELECT key FROM preferences WHERE scope='test' ORDER BY key`)
          .map((row) => row.key)
      ).toStrictEqual(['after', 'before']);
    });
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
  'transaction ownership does not expose the root database after expiry',
  async ({ databases, expect }) => {
    let escaped: ServerTransactionContext | undefined;

    await withContexts(databases, async (context) => {
      context.transaction(['settings'], (scope) => {
        escaped = scope;
      });
      expect(typeof escaped!.transactionOwner).toBe('symbol');
      expect('owner' in escaped!).toBe(false);
      expect(() => escaped!.db.orm).toThrow(/transaction scope has ended/);
    });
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

    await withContexts(databases, async (context) => {
      const guarded = (key: string) =>
        withPublicationGuard(context, publish(key, 'null')).pipe(
          Effect.provideService(
            WorkflowEngine.WorkflowInstance,
            WorkflowEngine.WorkflowInstance.initial(workflow, 'publication')
          )
        );
      const stored = (key: string) =>
        context.db.orm.get(
          sql`SELECT key FROM preferences WHERE scope='publication' AND key=${key}`
        );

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

      expect(await run(context, guarded('held'))).toBe('held');
      expect(stored('held')).toEqual({ key: 'held' });

      context.db.orm
        .update(workflow_executions)
        .set({ cancellation_mode: 'safe', status: 'cancelling' })
        .where(eq(workflow_executions.execution_id, 'publication'))
        .run();

      expect((await run(context, Effect.flip(guarded('fenced')))).kind).toBe('cancelled');
      expect(stored('fenced')).toBeUndefined();
    });
  }
);
