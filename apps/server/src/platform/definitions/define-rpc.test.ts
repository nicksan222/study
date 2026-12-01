/** @file Tests native RPC handler construction, forwarding, streaming and StudyError wire mapping. */

import { StudyError, failureSchema } from '@study/contracts';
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
import type { Scope } from 'effect';
import type { RpcClient } from 'effect/rpc';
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

/** Serve `layer` and run `use` with a flat in-memory client for the group. */
function withClient<R extends Rpc.Any, LE, A, E>(
  group: RpcGroup.RpcGroup<R>,
  layer: Layer.Layer<Rpc.ToHandler<R>, LE>,
  use: (client: RpcClient.RpcClient.Flat<R>) => Effect.Effect<A, E, Scope.Scope>
) {
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        return yield* use(yield* RpcTest.makeClient(group, { flatten: true }));
      }).pipe(Effect.provide(layer))
    )
  );
}

const read = (client: RpcClient.RpcClient.Flat<RpcGroup.Rpcs<typeof Group>>) =>
  client('test.read', { name: 'Ada' });

const drain = (client: RpcClient.RpcClient.Flat<RpcGroup.Rpcs<typeof Streams>>) =>
  client('test.stream', undefined).pipe(Stream.runCollect, Effect.flip);

test.unit.stable(
  'maps StudyError to its public failure for unary, stream, wrapped-stream and dequeue results',
  async ({ expect }) => {
    const error = new StudyError('rate_limited', 'slow', {
      retryAfterMs: 42,
      resource: 'ai_capacity',
      cause: new Error('private provider response')
    });
    const stream = Stream.concat(Stream.succeed('first'), Stream.fail(error));
    const failures = await Promise.all([
      withClient(
        Group,
        defineRpc(Group, {}, () => ({ 'test.read': () => Effect.fail(error) })),
        (client) => Effect.flip(read(client))
      ),
      withClient(
        Streams,
        defineRpc(Streams, {}, () => ({ 'test.stream': () => Rpc.fork(stream) })),
        drain
      ),
      withClient(
        Streams,
        defineRpc(Streams, {}, () => ({ 'test.stream': () => Effect.succeed(stream) })),
        drain
      ),
      withClient(
        Streams,
        defineRpc(Streams, {}, () => ({
          'test.stream': () =>
            Effect.gen(function* () {
              const queue = yield* Queue.make<string, StudyError>();

              yield* Queue.offer(queue, 'first');
              yield* Queue.fail(queue, error);

              return queue;
            })
        })),
        drain
      )
    ]);

    for (const failure of failures)
      expect(failure).toStrictEqual({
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
      const release = Effect.sync(() => {
        released++;
      });
      const handlers = defineRpc(snapshots, {}, () => ({
        'test.snapshot': () =>
          wrap(Effect.acquireRelease(Effect.succeed('snapshot'), () => release))
      })).pipe(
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
  'handlers acquire named dependencies lazily, in order and per scope, and operations keep their own',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const acquired: string[] = [];
    const layer = defineRpc(
      Group,
      {
        prefix: Effect.map(Initialization, (prefix) => {
          acquired.push(`prefix:${prefix}`);

          return prefix;
        }),
        resource: Effect.acquireRelease(
          Effect.sync(() => acquired.push('resource')),
          () => Effect.sync(() => acquired.push('release'))
        )
      },
      ({ prefix }) => ({
        'test.read': ({ name }) => Effect.map(Operation, (suffix) => prefix + name + suffix)
      })
    );

    assert.deepStrictEqual(acquired, []);

    for (const prefix of ['Hello ', 'Ciao '])
      assert.strictEqual(
        await withClient(
          Group,
          layer.pipe(
            Layer.provide(Layer.succeed(Initialization, prefix)),
            Layer.provide(Layer.succeed(Operation, '!'))
          ),
          read
        ),
        prefix + 'Ada!'
      );

    assert.deepStrictEqual(acquired, [
      'prefix:Hello ',
      'resource',
      'release',
      'prefix:Ciao ',
      'resource',
      'release'
    ]);
  }
);

test.unit.stable(
  'stream cancellation releases the handler resource',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    let released = 0;
    const started = Deferred.makeUnsafe<void>();
    const stream = Stream.unwrap(
      Effect.acquireRelease(Deferred.succeed(started, undefined), () =>
        Effect.sync(() => {
          released++;
        })
      ).pipe(Effect.as(Stream.never))
    );

    await withClient(
      Streams,
      defineRpc(Streams, {}, () => ({ 'test.stream': () => Effect.succeed(stream) })),
      (client) =>
        Effect.gen(function* () {
          const fiber = yield* client('test.stream', undefined).pipe(
            Stream.runDrain,
            Effect.forkChild
          );

          yield* Deferred.await(started);
          yield* Fiber.interrupt(fiber);
        })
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
    const layer = defineRpc(Other, {}, () => ({ other: () => Effect.fail(other) }));
    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const handler = yield* Other.accessHandler('other');

        return yield* handler(undefined, {} as Parameters<typeof handler>[1]).pipe(Effect.flip);
      }).pipe(Effect.provide(layer))
    );

    assert.strictEqual(result, other);
    const initialization = new StudyError('config', 'initialization');
    const failed = defineRpc(Group, { initialization: Effect.fail(initialization) }, () => ({
      'test.read': () => Effect.succeed('')
    }));

    assert.strictEqual(
      await Effect.runPromise(Layer.build(failed).pipe(Effect.scoped, Effect.flip)),
      initialization
    );
    const defect = new Error('defect');
    const broken = defineRpc(Group, {}, () => ({ 'test.read': () => Effect.die(defect) }));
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
  defineRpc(Group, {}, () => ({}));
  const extra = () => ({ 'test.read': () => Effect.succeed(''), extra: () => Effect.void });

  // @ts-expect-error extra handler
  defineRpc(Group, {}, extra);
  // @ts-expect-error wrong payload
  defineRpc(Group, {}, () => ({ 'test.read': (_input: number) => Effect.succeed('') }));
  // @ts-expect-error wrong success
  defineRpc(Group, {}, () => ({ 'test.read': () => Effect.succeed(1) }));
  // @ts-expect-error unrelated errors must be allowed by the contract
  defineRpc(Group, {}, () => ({ 'test.read': () => Effect.fail({ _tag: 'Other' }) }));
  const layer = defineRpc(Group, { prefix: Initialization }, ({ prefix }) => ({
    'test.read': ({ name }) => Effect.map(Operation, (suffix) => prefix + name + suffix)
  }));
  const exact: Layer.Layer<Rpc.Handler<'test.read'>, never, Initialization | Operation> = layer;
  // @ts-expect-error operation requirement cannot disappear
  const missingOperation: Layer.Layer<Rpc.Handler<'test.read'>, never, Initialization> = layer;
  const stream = defineRpc(Streams, {}, () => ({
    'test.stream': () =>
      Effect.map(Initialization, (prefix) =>
        Stream.map(Stream.fromEffect(Operation), (suffix) => prefix + suffix)
      )
  }));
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
  const live = defineRpc(snapshots, {}, () => ({
    'test.snapshot': () => Effect.succeed('snapshot')
  }));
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
    const results = await withClient(Pair, layer, (client) =>
      Effect.all([
        client('test.read', { name: 'Ada' }),
        client('test.shout', { name: 'Ada' }),
        Effect.flip(client('test.shout', { name: 'nobody' }))
      ])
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
  // @ts-expect-error a handler-less group must forward every tag
  defineRpc(Group, { other: Effect.succeed(service) });

  return [
    defineRpc(Group, { test: Effect.succeed(service) }, none),
    defineRpc(Group, { test: Effect.succeed(service) })
  ];
}

void forwardingTypeAssertions;
