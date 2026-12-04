/** @file Exercises schema-checked store queries and mutations against real SQLite contexts. It verifies per-database binding, transaction-only mutation views, and typed operation behavior. */

import type { SourceId, StudyError } from '@study/contracts';
import { eq, sql, workflow_executions } from '@study/db';
import type { Db } from '@study/db';
import { test } from '@study/testing';
import { Effect, Option, Schema } from 'effect';
import { Workflow, WorkflowEngine } from 'effect/workflow';

import { ServerContext } from '#server/platform/database/context';
import type { ServerTransactionContext } from '#server/platform/database/context';
import { Database } from '#server/platform/database/database';
import type { StoreResources, Transaction } from '#server/platform/definitions/define-store';
import {
  defineStore,
  publicationAtomic,
  transaction,
  transactionDatabase
} from '#server/platform/definitions/define-store';
import { withPublicationGuard } from '#server/platform/workflows/publication';
import { seedExecution } from '#testing/workflow-admission';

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

const items = defineStore('settings', ({ db }: StoreResources) => ({
  item: (id: number) => Number(db.orm.get<{ n: bigint }>(sql`SELECT ${id} AS n`)!.n),
  insert: (value: string) => value
}));

function makePreferenceRows({ db }: StoreResources) {
  const insert = (key: string) => {
    db.orm.run(sql`INSERT INTO preferences (scope, key, value) VALUES ('test', ${key}, 'null')`);

    return key;
  };

  return { insert, insertLater: (key: string): unknown => Promise.resolve(insert(key)) };
}

const preferences = defineStore('settings', makePreferenceRows);

test.server.stable(
  'stores bind once per transaction and database and reject leaked rows',
  async ({ databases, expect }) => {
    let bindings = 0;
    const bound = defineStore('settings', ({ db }: StoreResources) => {
      bindings++;

      return {
        value: () =>
          JSON.parse(
            db.orm.get<{ value: string }>(sql`SELECT value FROM preferences WHERE scope='bound'`)
              ?.value ?? 'null'
          ) as string | null,
        save: (value: string) => {
          db.orm.run(
            sql`INSERT INTO preferences(scope,key,value) VALUES('bound','key',${JSON.stringify(value)})`
          );
        }
      };
    });
    let leaked: { item(id: number): number } | undefined;

    await withContexts(
      databases,
      async (a, b) => {
        await run(
          a,
          transaction((tx) => tx.store(bound).save('left'))
        );
        await run(
          b,
          transaction((tx) => tx.store(bound).save('right'))
        );

        expect(
          await run(
            a,
            transaction((tx) => tx.store(bound).value())
          )
        ).toBe('left');
        expect(
          await run(
            b,
            transaction((tx) => tx.store(bound).value())
          )
        ).toBe('right');
        expect(bindings).toBe(4);
        expect(
          await run(
            a,
            transaction((tx) => {
              leaked = tx.store(items);

              return leaked.item(3);
            })
          )
        ).toBe(3);
        expect(() => leaked!.item(4)).toThrow(/transaction.*active/i);
      },
      2
    );
  }
);

test.unit.stable('defineStore merges named row factories and rejects duplicates', ({ expect }) => {
  const resources = {} as StoreResources;
  const merged = defineStore(
    'settings',
    () => ({ first: () => 1 }),
    () => ({ second: () => 2 })
  );
  const duplicate = defineStore(
    'settings',
    () => ({ item: () => 1 }),
    () => ({ item: () => 2 })
  );

  expect(Object.keys(merged.make(resources))).toStrictEqual(['first', 'second']);
  expect(merged.scope).toBe('settings');
  expect(() => duplicate.make(resources)).toThrow(/Duplicate store row item/);
});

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

    expect(serialized).toMatch(/store.settings.insert/);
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

function storeTypeAssertions() {
  const writes: Effect.Effect<string, StudyError, Database> = transaction((tx) =>
    tx.store(items).insert('value')
  );

  void writes;
  // @ts-expect-error Database remains required at execution.
  const missingDatabase: Effect.Effect<string, StudyError> = transaction((tx) =>
    tx.store(items).insert('value')
  );

  void missingDatabase;
  // @ts-expect-error scopes come from the canonical dependency contract
  defineStore('not-a-scope', () => ({}));
  transaction((tx) => {
    // @ts-expect-error row methods keep their parameter types
    tx.store(items).item('bad');
  });
}

void storeTypeAssertions;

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

      seedExecution(context.db, 'publication', { tag: workflow._tag });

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
