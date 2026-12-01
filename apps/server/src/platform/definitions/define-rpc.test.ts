import { StudyError, failureSchema } from '@study/contracts';
/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Tests the native RPC handler builder across scoped construction, streaming and     │
 * │ ordinary results, and error mapping. It verifies StudyError fields survive the wire      │
 * │ boundary without losing handler dependencies.                                            │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Asserts: maps StudyError through native RPC without losing retryAfterMs; handler       │
 * │   creation is lazy and scoped, and operations retain their dependencies.                 │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Uses native RPC directly and real SQLite revisions for generated live snapshots.        │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { dependency, endpointGroup, liveQuery } from '@study/contracts';
import { test } from '@study/testing';
import {
  Cause,
  Context,
  Deferred,
  Effect,
  Exit,
  Fiber,
  Layer,
  Queue,
  Result,
  Schema,
  Stream
} from 'effect';
import { Rpc, RpcGroup, RpcTest } from 'effect/rpc';

import { ServerContext } from '#server/platform/database/context';
import { Database } from '#server/platform/database/database';
import type { LiveQueries } from '#server/platform/database/live-queries';
import { defineRpc } from '#server/platform/definitions/define-rpc';
import { testLiveQueries } from '#testing/live-queries';

const Group = RpcGroup.make(
  Rpc.make('test.read', {
    payload: { name: Schema.String },
    success: Schema.String,
    error: failureSchema
  })
);

const Streams = RpcGroup.make(
  Rpc.make('test.stream', { success: Schema.String, error: failureSchema, stream: true })
);

test.unit.stable(
  'maps StudyError through native RPC without losing public metadata or exposing causes',
  async ({ expect }) => {
    const layer = defineRpc(
      Group,
      Effect.succeed({
        'test.read': () =>
          Effect.fail(
            new StudyError('rate_limited', 'slow', {
              retryAfterMs: 42,
              resource: 'ai_capacity',
              cause: new Error('private provider response')
            })
          )
      })
    );
    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const client = yield* RpcTest.makeClient(Group, { flatten: true });

          return yield* client('test.read', { name: 'Ada' }).pipe(Effect.flip);
        }).pipe(Effect.provide(layer))
      )
    );

    expect(result).toStrictEqual({
      kind: 'rate_limited',
      message: 'slow',
      retryAfterMs: 42,
      resource: 'ai_capacity'
    });
  }
);

for (const [wrapper, wrap] of [
  ['fork', Rpc.fork],
  ['uninterruptible', Rpc.uninterruptible]
] as const)
  test.server.stable(
    `generated live queries scope wrapped snapshots through the real revision service: ${wrapper}`,
    async ({ databases, expect }) => {
      const location = await databases();
      const context = new ServerContext(await location.open());
      const snapshots = endpointGroup({
        read: liveQuery(
          'test.snapshot',
          { payload: {}, success: Schema.String, error: failureSchema },
          { dependencies: [dependency.settings], refresh: 'database' }
        )
      });
      let released = 0;
      const handlers = defineRpc(
        snapshots,
        Effect.succeed({
          'test.snapshot': () =>
            wrap(
              Effect.acquireRelease(Effect.succeed('snapshot'), () =>
                Effect.sync(() => {
                  released++;
                })
              )
            )
        })
      ).pipe(
        Layer.provide(testLiveQueries),
        Layer.provide(Layer.succeed(Database, { store: context }))
      );

      try {
        const frames = await Effect.runPromise(
          Effect.scoped(
            Effect.gen(function* () {
              const client = yield* RpcTest.makeClient(snapshots);

              return yield* client['test.snapshot.live']({}).pipe(
                Stream.filter((frame) => frame._tag === 'Snapshot'),
                Stream.take(1),
                Stream.runCollect
              );
            }).pipe(Effect.provide(handlers))
          )
        );

        expect(frames.map((frame) => Result.getOrThrow(frame.result))).toStrictEqual(['snapshot']);
        expect(released).toBe(1);
      } finally {
        context.close();
        await location.cleanup();
      }
    }
  );

class Initialization extends Context.Service<Initialization, string>()('test/RpcInitialization') {}

class Operation extends Context.Service<Operation, string>()('test/RpcOperation') {}

test.unit.stable(
  'handler creation is lazy and scoped, and operations retain their dependencies',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    let acquisitions = 0;
    let releases = 0;
    const release = Effect.sync(() => {
      releases++;
    });
    const layer = defineRpc(
      Group,
      Effect.gen(function* () {
        const prefix = yield* Initialization;

        yield* Effect.acquireRelease(
          Effect.sync(() => {
            acquisitions++;
          }),
          () => release
        );

        return {
          'test.read': ({ name }) => Effect.map(Operation, (suffix) => prefix + name + suffix)
        };
      })
    );

    assert.strictEqual(acquisitions, 0);

    for (const prefix of ['Hello ', 'Ciao ']) {
      const value = await Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const client = yield* RpcTest.makeClient(Group, { flatten: true });

            return yield* client('test.read', { name: 'Ada' });
          }).pipe(
            Effect.provide(
              layer.pipe(
                Layer.provide(Layer.succeed(Initialization, prefix)),
                Layer.provide(Layer.succeed(Operation, '!'))
              )
            )
          )
        )
      );

      assert.strictEqual(value, prefix + 'Ada!');
    }

    assert.strictEqual(acquisitions, 2);
    assert.strictEqual(releases, 2);
  }
);

for (const wrapped of [false, true])
  test.unit.stable(`stream StudyError mapping, effect wrapped: ${wrapped}`, async ({ expect }) => {
    const error = new StudyError('transient', 'retry', { retryAfterMs: 17 });
    const stream = Stream.concat(Stream.succeed('first'), Stream.fail(error));
    const layer = wrapped
      ? defineRpc(Streams, Effect.succeed({ 'test.stream': () => Effect.succeed(stream) }))
      : defineRpc(Streams, Effect.succeed({ 'test.stream': () => Rpc.fork(stream) }));
    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const client = yield* RpcTest.makeClient(Streams, { flatten: true });

          return yield* client('test.stream', undefined).pipe(Stream.runCollect, Effect.flip);
        }).pipe(Effect.provide(layer))
      )
    );

    expect(result).toStrictEqual({ kind: 'transient', message: 'retry', retryAfterMs: 17 });
  });

test.unit.stable('native dequeue handlers retain streaming failures', async ({ expect }) => {
  const layer = defineRpc(
    Streams,
    Effect.succeed({
      'test.stream': () =>
        Effect.gen(function* () {
          const queue = yield* Queue.make<string, StudyError>();

          yield* Queue.offer(queue, 'first');
          yield* Queue.fail(
            queue,
            new StudyError('transient', 'queue failed', { retryAfterMs: 9 })
          );

          return queue;
        })
    })
  );
  const result = await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const client = yield* RpcTest.makeClient(Streams, { flatten: true });

        return yield* client('test.stream', undefined).pipe(Stream.runCollect, Effect.flip);
      }).pipe(Effect.provide(layer))
    )
  );

  expect(result).toStrictEqual({ kind: 'transient', message: 'queue failed', retryAfterMs: 9 });
});

test.unit.stable(
  'stream cancellation releases the handler resource',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    let released = 0;
    const release = Effect.sync(() => {
      released++;
    });

    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const started = yield* Deferred.make<void>();
          const layer = defineRpc(
            Streams,
            Effect.succeed({
              'test.stream': () =>
                Effect.succeed(
                  Stream.unwrap(
                    Effect.acquireRelease(Deferred.succeed(started, undefined), () => release).pipe(
                      Effect.as(Stream.never)
                    )
                  )
                )
            })
          );

          yield* Effect.gen(function* () {
            const client = yield* RpcTest.makeClient(Streams, { flatten: true });
            const fiber = yield* client('test.stream', undefined).pipe(
              Stream.runDrain,
              Effect.forkChild
            );

            yield* Deferred.await(started);
            yield* Fiber.interrupt(fiber);
          }).pipe(Effect.provide(layer));
        })
      )
    );
    assert.strictEqual(released, 1);
  }
);

test.unit.stable(
  'preserves unrelated typed errors, initialization failures and defects',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const Other = RpcGroup.make(
      Rpc.make('other', {
        success: Schema.String,
        error: Schema.Struct({ _tag: Schema.Literal('Other') })
      })
    );
    const other = { _tag: 'Other' as const };
    const layer = defineRpc(Other, Effect.succeed({ other: () => Effect.fail(other) }));
    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const handler = yield* Other.accessHandler('other');

        return yield* handler(undefined, {} as Parameters<typeof handler>[1]).pipe(Effect.flip);
      }).pipe(Effect.provide(layer))
    );

    assert.strictEqual(result, other);
    const initialization = new StudyError('config', 'initialization');
    const failed = defineRpc(
      Group,
      Effect.fail(initialization) as Effect.Effect<
        { 'test.read': () => Effect.Effect<string> },
        StudyError
      >
    );

    assert.strictEqual(
      await Effect.runPromise(Layer.build(failed).pipe(Effect.scoped, Effect.flip)),
      initialization
    );
    const defect = new Error('defect');
    const broken = defineRpc(Group, Effect.succeed({ 'test.read': () => Effect.die(defect) }));
    const exit = await Effect.runPromise(
      Effect.gen(function* () {
        const handler = yield* Group.accessHandler('test.read');

        return yield* Effect.exit(handler({ name: 'Ada' }, {} as Parameters<typeof handler>[1]));
      }).pipe(Effect.provide(broken))
    );

    assert.ok(Exit.isFailure(exit));
    assert.ok(Cause.hasDies(exit.cause));
  }
);

function typeAssertions() {
  // @ts-expect-error missing handler
  defineRpc(Group, Effect.succeed({}));
  const extra = Effect.succeed({ 'test.read': () => Effect.succeed(''), extra: () => Effect.void });

  // @ts-expect-error extra handler
  defineRpc(Group, extra);
  // @ts-expect-error wrong payload
  defineRpc(Group, Effect.succeed({ 'test.read': (_input: number) => Effect.succeed('') }));
  // @ts-expect-error wrong success
  defineRpc(Group, Effect.succeed({ 'test.read': () => Effect.succeed(1) }));
  // @ts-expect-error unrelated errors must be allowed by the contract
  defineRpc(Group, Effect.succeed({ 'test.read': () => Effect.fail({ _tag: 'Other' }) }));
  const layer = defineRpc(
    Group,
    Effect.map(Initialization, (prefix) => ({
      'test.read': ({ name }) => Effect.map(Operation, (suffix) => prefix + name + suffix)
    }))
  );
  const exact: Layer.Layer<Rpc.Handler<'test.read'>, never, Initialization | Operation> = layer;
  // @ts-expect-error operation requirement cannot disappear
  const missingOperation: Layer.Layer<Rpc.Handler<'test.read'>, never, Initialization> = layer;
  const stream = defineRpc(
    Streams,
    Effect.succeed({
      'test.stream': () =>
        Effect.map(Initialization, (prefix) =>
          Stream.map(Stream.fromEffect(Operation), (suffix) => prefix + suffix)
        )
    })
  );
  const streamExact: Layer.Layer<
    Rpc.Handler<'test.stream'>,
    never,
    Initialization | Operation
  > = stream;
  // @ts-expect-error effect-wrapped stream requirements cannot disappear
  const missingStreamOperation: Layer.Layer<
    Rpc.Handler<'test.stream'>,
    never,
    Initialization
  > = stream;

  const snapshots = endpointGroup({
    read: liveQuery(
      'test.snapshot',
      { payload: {}, success: Schema.String, error: failureSchema },
      { dependencies: [dependency.settings], refresh: 'database' }
    )
  });
  const live = defineRpc(
    snapshots,
    Effect.succeed({ 'test.snapshot': () => Effect.succeed('snapshot') })
  );
  const liveExact: Layer.Layer<
    Rpc.ToHandler<RpcGroup.Rpcs<typeof snapshots>>,
    never,
    LiveQueries
  > = live;
  // @ts-expect-error live query handlers require their scoped reactive service
  const missingLiveService: Layer.Layer<
    Rpc.ToHandler<RpcGroup.Rpcs<typeof snapshots>>,
    never
  > = live;

  return {
    exact,
    missingOperation,
    streamExact,
    missingStreamOperation,
    liveExact,
    missingLiveService
  };
}

void typeAssertions;

test.unit.stable(
  'RPC harness acquires named dependencies lazily in declaration order',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const acquired: string[] = [];
    const layer = defineRpc(
      Group,
      {
        greeting: Effect.sync(() => {
          acquired.push('greeting');

          return 'Hello';
        }),
        punctuation: Effect.sync(() => {
          acquired.push('punctuation');

          return '!';
        })
      },
      ({ greeting, punctuation }) => ({
        'test.read': ({ name }) => Effect.succeed(`${greeting}, ${name}${punctuation}`)
      })
    );

    assert.deepStrictEqual(acquired, []);
    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const client = yield* RpcTest.makeClient(Group, { flatten: true });

          return yield* client('test.read', { name: 'Ada' });
        }).pipe(Effect.provide(layer))
      )
    );

    assert.strictEqual(result, 'Hello, Ada!');
    assert.deepStrictEqual(acquired, ['greeting', 'punctuation']);
  }
);

test.unit.stable(
  'RPC harness forwards unwritten tags to the named service and runs async handlers',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;
    const Pair = RpcGroup.make(
      Rpc.make('test.read', {
        payload: { name: Schema.String },
        success: Schema.String,
        error: failureSchema
      }),
      Rpc.make('test.shout', {
        payload: { name: Schema.String },
        success: Schema.String,
        error: failureSchema
      })
    );
    const service = {
      read: ({ name }: { readonly name: string }) => Effect.succeed(`read ${name}`),
      fail: () => Effect.fail(new StudyError('not_found', 'missing'))
    };
    const layer = defineRpc(Pair, { test: Effect.succeed(service) }, (_services, waiting) => ({
      'test.shout': waiting(async ({ test }, { name }) => {
        const read = await test.read({ name });

        if (name === 'nobody') await test.fail();

        return read.toUpperCase();
      })
    }));
    const results = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const client = yield* RpcTest.makeClient(Pair, { flatten: true });

          return [
            yield* client('test.read', { name: 'Ada' }),
            yield* client('test.shout', { name: 'Ada' }),
            yield* Effect.flip(client('test.shout', { name: 'nobody' }))
          ] as const;
        }).pipe(Effect.provide(layer))
      )
    );

    assert.deepStrictEqual(results.slice(0, 2), ['read Ada', 'READ ADA']);
    assert.strictEqual(results[2].kind, 'not_found');
  }
);

function forwardingTypeAssertions() {
  const service = { read: (_input: { readonly name: string }) => Effect.succeed('') };
  const extra = { read: (_input: { name: string }, _extra: number) => Effect.succeed('') };
  const wrong = { read: () => Effect.succeed(1) };
  const none = () => ({});

  // @ts-expect-error tags without a forwardable operation need a handler
  defineRpc(Group, { other: Effect.succeed(service) }, none);
  // @ts-expect-error operations that take more than the payload are not forwarded
  defineRpc(Group, { test: Effect.succeed(extra) }, none);
  // @ts-expect-error operations must return the contract result
  defineRpc(Group, { test: Effect.succeed(wrong) }, none);

  return defineRpc(Group, { test: Effect.succeed(service) }, none);
}

void forwardingTypeAssertions;
