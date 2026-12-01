/** @file Tests defineService construction, typed failures, thrown-error normalization and cancellation. */

import { StudyError } from '@study/contracts';
import { test } from '@study/testing';
import { Cause, Context, Effect, Exit, Fiber, Layer } from 'effect';

import { Database } from '#server/platform/database/database';
import { perCall } from '#server/platform/definitions/async-bridge';
import { asyncOperation, defineService } from '#server/platform/definitions/define-service';

// Every service captures the database once and supplies it to its operations.
const database = Effect.provideService(Database, { store: {} as Database['Service']['store'] });

class Greeting extends Context.Service<Greeting, string>()('test/Greeting') {}

class Publication extends Context.Service<Publication, string>()('test/Publication') {}

/** Build the service with its database and greeting, then run `use` against the instance. */
function using<I, S, E, A, X>(
  service: Context.Key<I, S> & { readonly layer: Layer.Layer<I, E, Database | Greeting> },
  use: (instance: S) => Effect.Effect<A, X>
) {
  return Effect.runPromise(
    Effect.gen(function* () {
      return yield* use(yield* service);
    }).pipe(Effect.provide(service.layer), database, Effect.provideService(Greeting, 'Hello'))
  );
}

/** Run the service's failing operation and return what it failed with. */
function failure<I, E>(
  service: Context.Key<I, { readonly fail: () => Effect.Effect<unknown, unknown> }> & {
    readonly layer: Layer.Layer<I, E, Database | Greeting>;
  }
) {
  return () => using(service, (instance) => Effect.flip(instance.fail()));
}

test.unit.stable(
  'generator factories acquire dependencies once, lazily, and run plain and Effect operations',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    let acquisitions = 0;
    const service = defineService('test/Greeter', function* () {
      acquisitions++;
      const greeting = yield* Greeting;

      return {
        greet: (name: string) => Effect.succeed(`${greeting}, ${name}`),
        *plain(name: string) {
          yield* Effect.yieldNow;

          return `${greeting}, ${name}`;
        }
      };
    });

    assert.strictEqual(acquisitions, 0);
    const result = await using(service, (instance) =>
      Effect.all([instance.greet('Ada'), instance.plain('Bob')])
    );

    assert.deepStrictEqual(result, ['Hello, Ada', 'Hello, Bob']);
    assert.strictEqual(acquisitions, 1);
  }
);

test.unit.stable(
  'operations keep expected failures and normalize thrown values at any step',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const cause = new Error('private');
    const conflict = { _tag: 'Conflict' as const, revision: 42 };
    const domain = new StudyError('transient', 'unavailable', { cause, retryAfterMs: 123 });
    const failures = [
      [
        'typed failure',
        conflict,
        failure(defineService('test/Typed', {}, () => ({ fail: () => Effect.fail(conflict) })))
      ],
      [
        'StudyError',
        domain,
        failure(defineService('test/Domain', {}, () => ({ fail: () => Effect.fail(domain) })))
      ],
      [
        'StudyError thrown by a plain generator',
        domain,
        failure(
          defineService('test/PlainDomain', function* () {
            yield* Greeting;

            return {
              *fail() {
                yield* Effect.yieldNow;

                throw domain;
              }
            };
          })
        )
      ],
      [
        'synchronous construction throw',
        cause,
        failure(
          defineService('test/Throw', {}, () => ({
            fail: (): Effect.Effect<void> => {
              throw cause;
            }
          }))
        )
      ],
      [
        'throw from a plain generator',
        cause,
        failure(
          defineService('test/PlainThrow', function* () {
            yield* Greeting;

            return {
              *fail() {
                yield* Effect.yieldNow;

                throw cause;
              }
            };
          })
        )
      ]
    ] as const;

    for (const [name, expected, failing] of failures) {
      const result = await failing();

      if (expected === cause) {
        assert.ok(result instanceof StudyError, name);
        assert.strictEqual(result.cause, cause, name);
      } else assert.strictEqual(result, expected, name);
    }
  }
);

test.unit.stable(
  'service operations remain lazy and cancellable',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    let started = 0;
    let constructed = 0;
    let cancelled = 0;
    const service = defineService('test/Cancel', {}, () => ({
      wait: () => {
        constructed++;

        return Effect.sync(() => {
          started++;
        }).pipe(
          Effect.andThen(Effect.never),
          Effect.ensuring(
            Effect.sync(() => {
              cancelled++;
            })
          )
        );
      }
    }));

    await using(service, (instance) =>
      Effect.gen(function* () {
        const operation = instance.wait();

        assert.strictEqual(started, 0);
        assert.strictEqual(constructed, 0);
        const fiber = yield* Effect.forkChild(operation);

        yield* Effect.yieldNow;
        yield* Fiber.interrupt(fiber);
        const [exit] = yield* Fiber.awaitAll([fiber]);

        assert.ok(Exit.isFailure(exit));
        assert.ok(Cause.hasInterruptsOnly(exit.cause));
      })
    );
    assert.strictEqual(started, 1);
    assert.strictEqual(constructed, 1);
    assert.strictEqual(cancelled, 1);
  }
);

test.unit.stable(
  'service methods retain their individual capability requirements',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const guarded = defineService('test/Guarded', {}, () => ({
      publish: () => Effect.map(Publication, (owner) => `published:${owner}`)
    }));
    const action = Effect.flatMap(guarded, (service) => service.publish()).pipe(
      Effect.provide(guarded.layer),
      database
    );
    const typed: Effect.Effect<string, StudyError, Publication> = action;

    assert.ok(
      (await Effect.runPromise(typed.pipe(Effect.provideService(Publication, 'current')))) ===
        'published:current'
    );
  }
);

test.unit.stable(
  'async operations bind function uses and resolve perCall dependencies in each caller context',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    let resolutions = 0;
    const greet = asyncOperation(
      {
        greeting: perCall(
          Effect.map(Greeting, (greeting) => {
            resolutions++;

            return greeting;
          })
        ),
        owner: (suffix: string) => Effect.map(Publication, (owner) => `${owner}${suffix}`),
        reject: () => Effect.fail(new StudyError('not_found', 'Missing'))
      },
      async ({ greeting, owner, reject }, name: string) => {
        const failure = await reject().then(
          () => 'resolved',
          (error: StudyError) => error.kind
        );

        return `${greeting}, ${name} from ${await owner('!')} (${failure})`;
      }
    );
    const call = (greeting: string, owner: string) =>
      Effect.runPromise(
        greet('Ada').pipe(
          Effect.provideService(Greeting, greeting),
          Effect.provideService(Publication, owner)
        )
      );

    assert.strictEqual(await call('Hello', 'first'), 'Hello, Ada from first! (not_found)');
    assert.strictEqual(await call('Ciao', 'second'), 'Ciao, Ada from second! (not_found)');
    assert.strictEqual(resolutions, 2);

    const unavailable = new StudyError('unsupported', 'Unavailable here');
    const failing = asyncOperation(
      { control: perCall(Effect.fail(unavailable)) },
      async () => 'ran'
    );

    assert.strictEqual(await Effect.runPromise(Effect.flip(failing())), unavailable);
  }
);

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

type Assert<T extends true> = T;

function typeAssertions() {
  const acquisitionFailure = { _tag: 'Acquisition' as const };
  const operationFailure = { _tag: 'Conflict' as const, revision: 42 };
  const service = defineService('test/PreciseTypes', function* () {
    yield* Greeting;
    yield* Effect.fail(acquisitionFailure);

    return { publish: () => Effect.flatMap(Publication, () => Effect.fail(operationFailure)) };
  });
  const operation = Effect.flatMap(service, (instance) => instance.publish()).pipe(
    Effect.provide(service.layer.pipe(Layer.provide(Layer.succeed(Greeting, 'hello')))),
    database
  );
  const inferred = defineService('test/Types', {}, () => ({
    greet: (name: string) => Effect.succeed(name.length)
  }));
  const output = Effect.flatMap(inferred, (instance) => {
    // @ts-expect-error method input is inferred
    void instance.greet(1);

    return instance.greet('Ada');
  });
  const first = defineService('test/FirstIdentity', {}, () => ({ read: () => Effect.void }));
  const second = defineService('test/SecondIdentity', {}, () => ({ read: () => Effect.void }));
  const misidentified = Effect.flatMap(first, (instance) => instance.read()).pipe(
    Effect.provide(second.layer),
    database
  );
  const guarded = defineService('test/GuardedTypes', {}, () => ({
    publish: () => Effect.map(Publication, (owner) => owner.length)
  }));
  const unguarded = Effect.flatMap(guarded, (instance) => instance.publish()).pipe(
    Effect.provide(guarded.layer),
    database
  );

  // @ts-expect-error identically shaped services with different names are distinct dependencies
  void Effect.runPromise(misidentified);
  // @ts-expect-error publication capability must be provided by the caller
  void Effect.runPromise(unguarded);

  const assertions: [
    Assert<Equal<Effect.Success<typeof output>, number>>,
    Assert<Equal<Effect.Error<typeof output>, StudyError>>,
    Assert<
      Equal<
        Effect.Error<typeof operation>,
        typeof acquisitionFailure | typeof operationFailure | StudyError
      >
    >,
    Assert<Equal<Effect.Services<typeof operation>, Publication>>,
    Assert<Equal<Layer.Error<typeof service.layer>, typeof acquisitionFailure>>,
    Assert<Equal<Layer.Services<typeof service.layer>, Greeting | Database>>,
    Assert<Equal<Effect.Error<typeof service.make>, typeof acquisitionFailure>>,
    Assert<Equal<Effect.Services<typeof service.make>, Greeting | Database>>
  ] = [true, true, true, true, true, true, true, true];

  return assertions;
}

void typeAssertions;
