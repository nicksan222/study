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

test.unit.stable(
  'service acquires dependencies and runs operations',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const service = defineService('test/Greeter', function* () {
      const greeting = yield* Greeting;

      return { greet: (name: string) => Effect.succeed(`${greeting}, ${name}`) };
    });
    const result = yieldService(service);

    async function yieldService(definition: typeof service) {
      return Effect.runPromise(
        Effect.gen(function* () {
          const greeter = yield* definition;

          return yield* greeter.greet('Ada');
        }).pipe(
          Effect.provide(definition.layer.pipe(Layer.provide(Layer.succeed(Greeting, 'Hello')))),
          database
        )
      );
    }

    assert.ok((await result) === 'Hello, Ada');
  }
);

test.unit.stable(
  'service preserves typed failure identity and fields',
  async ({ assert: assertions, expect }) => {
    const assert: test.Assert = assertions;

    const failure = { _tag: 'Conflict' as const, revision: 42 };
    const service = defineService('test/Failure', {}, () => ({
      fail: () => Effect.fail(failure)
    }));
    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const instance = yield* service;

        return yield* Effect.flip(instance.fail());
      }).pipe(Effect.provide(service.layer), database)
    );

    assert.strictEqual(result, failure);
    expect(result).toStrictEqual({ _tag: 'Conflict', revision: 42 });
  }
);

test.unit.stable('service preserves a StudyError and its cause', async ({ assert: assertions }) => {
  const assert: test.Assert = assertions;

  const cause = new Error('underlying');
  const failure = new StudyError('transient', 'unavailable', { cause, retryAfterMs: 123 });
  const service = defineService('test/StudyFailure', {}, () => ({
    fail: () => Effect.fail(failure)
  }));
  const result = await Effect.runPromise(
    Effect.flatMap(service, (instance) => Effect.flip(instance.fail())).pipe(
      Effect.provide(service.layer),
      database
    )
  );

  assert.strictEqual(result, failure);
  assert.strictEqual(result.cause, cause);
  assert.strictEqual(result.retryAfterMs, 123);
});

test.unit.stable(
  'service suspends and normalizes synchronous construction throws',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const cause = new Error('private');
    const service = defineService('test/Throw', {}, () => ({
      fail: (): Effect.Effect<void> => {
        throw cause;
      }
    }));
    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const instance = yield* service;

        return yield* Effect.flip(instance.fail());
      }).pipe(Effect.provide(service.layer), database)
    );

    assert.strictEqual(result.cause, cause);
    assert.ok(result instanceof StudyError);
  }
);

test.unit.stable(
  'service runs plain generator operations and normalizes a throw at any step',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const cause = new Error('private');
    const failure = new StudyError('auth', 'missing');
    const service = defineService('test/Plain', function* () {
      const greeting = yield* Greeting;

      return {
        *greet(name: string) {
          yield* Effect.yieldNow;

          return `${greeting}, ${name}`;
        },
        *reject() {
          yield* Effect.yieldNow;

          throw failure;
        },
        *crash() {
          yield* Effect.yieldNow;

          throw cause;
        }
      };
    });
    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const instance = yield* service;
        const greeted: string = yield* instance.greet('Ada');

        return [
          greeted,
          yield* Effect.flip(instance.reject()),
          yield* Effect.flip(instance.crash())
        ] as const;
      }).pipe(Effect.provide(service.layer), database, Effect.provideService(Greeting, 'Hello'))
    );

    assert.strictEqual(result[0], 'Hello, Ada');
    assert.strictEqual(result[1], failure);
    assert.ok(result[2] instanceof StudyError);
    assert.strictEqual(result[2].cause, cause);
  }
);

function serviceTypeAssertions() {
  const service = defineService('test/Types', {}, () => ({
    greet: (name: string) => Effect.succeed(name.length)
  }));

  return Effect.gen(function* () {
    const instance = yield* service;
    const output: Effect.Effect<number, StudyError> = instance.greet('Ada');

    // @ts-expect-error method input is inferred
    instance.greet(1);

    return output;
  });
}

void serviceTypeAssertions;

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

    await Effect.runPromise(
      Effect.gen(function* () {
        const instance = yield* service;
        const operation = instance.wait();

        assert.strictEqual(started, 0);
        assert.strictEqual(constructed, 0);
        const fiber = yield* Effect.forkChild(operation);

        yield* Effect.yieldNow;
        yield* Fiber.interrupt(fiber);
        const [exit] = yield* Fiber.awaitAll([fiber]);

        assert.ok(Exit.isFailure(exit));
        assert.ok(Cause.hasInterruptsOnly(exit.cause));
      }).pipe(Effect.provide(service.layer), database)
    );
    assert.strictEqual(started, 1);
    assert.strictEqual(constructed, 1);
    assert.strictEqual(cancelled, 1);
  }
);

class Publication extends Context.Service<Publication, string>()('test/Publication') {}

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

type Assert<T extends true> = T;

function errorAndLayerTypeAssertions() {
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

  type OperationError = Assert<
    Equal<
      Effect.Error<typeof operation>,
      typeof acquisitionFailure | typeof operationFailure | StudyError
    >
  >;

  type OperationServices = Assert<Equal<Effect.Services<typeof operation>, Publication>>;

  type AcquisitionError = Assert<
    Equal<Layer.Error<typeof service.layer>, typeof acquisitionFailure>
  >;

  type AcquisitionServices = Assert<
    Equal<Layer.Services<typeof service.layer>, Greeting | Database>
  >;

  type ConstructionError = Assert<
    Equal<Effect.Error<typeof service.make>, typeof acquisitionFailure>
  >;

  type ConstructionServices = Assert<
    Equal<Effect.Services<typeof service.make>, Greeting | Database>
  >;

  const assertions: [
    OperationError,
    OperationServices,
    AcquisitionError,
    AcquisitionServices,
    ConstructionError,
    ConstructionServices
  ] = [true, true, true, true, true, true];

  return assertions;
}

void errorAndLayerTypeAssertions;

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

function publicationTypeAssertions() {
  const guarded = defineService('test/GuardedTypes', {}, () => ({
    publish: () => Effect.map(Publication, (owner) => owner.length)
  }));
  const action = Effect.flatMap(guarded, (service) => service.publish()).pipe(
    Effect.provide(guarded.layer),
    database
  );

  // @ts-expect-error publication capability must be provided by the caller
  void Effect.runPromise(action);

  return action;
}

void publicationTypeAssertions;

function serviceIdentityTypeAssertions() {
  const first = defineService('test/FirstIdentity', {}, () => ({ read: () => Effect.void }));
  const second = defineService('test/SecondIdentity', {}, () => ({ read: () => Effect.void }));
  const action = Effect.flatMap(first, (service) => service.read()).pipe(
    Effect.provide(second.layer),
    database
  );

  // @ts-expect-error identically shaped services with different names are distinct dependencies
  void Effect.runPromise(action);

  return action;
}

void serviceIdentityTypeAssertions;

test.unit.stable(
  'service harness accepts lazy generator factories and preserves dependency and failure types',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    let acquisitions = 0;
    const failure = new StudyError('invalid_input', 'rejected');
    const service = defineService('test/Generator', function* () {
      acquisitions++;
      const greeting = yield* Greeting;

      return { greet: () => Effect.succeed(greeting), reject: () => Effect.fail(failure) };
    });

    assert.strictEqual(acquisitions, 0);
    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const instance = yield* service;

        return [yield* instance.greet(), yield* Effect.flip(instance.reject())] as const;
      }).pipe(Effect.provide(service.layer), database, Effect.provideService(Greeting, 'hello'))
    );

    assert.strictEqual(acquisitions, 1);
    assert.strictEqual(result[0], 'hello');
    assert.strictEqual(result[1], failure);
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
