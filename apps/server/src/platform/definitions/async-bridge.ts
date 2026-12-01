/** @file Runs plain async feature code against Effect dependencies under the caller's fiber. */

import { StudyError } from '@study/contracts';
import type { Failure } from '@study/contracts';
import { Cause, Clock, Context, Effect, Exit, Fiber } from 'effect';

import type { SyncResult, Transaction } from '#server/platform/definitions/define-store';
import { transactionWith } from '#server/platform/definitions/define-store';
import { asStudyError, normalizeError } from '#server/platform/errors/classify-error';
import { recordCleanupFailure } from '#server/platform/observability/index';

/** Named dependencies: service tags or any effect that yields the dependency value. */
export type Dependencies = Record<string, Effect.Effect<any, any, any>>;

/** An effect-returning function the body calls; each call runs in the caller's context. */
type EffectFunction = (...args: any[]) => Effect.Effect<any, any, any>;

/**
 * Named `uses` entries: dependencies resolved before the body, `perCall` dependencies resolved
 * for each call, or effect-returning functions such as a feature's static operations.
 */
export type Uses = Record<string, Effect.Effect<any, any, any> | EffectFunction>;

/** Services the resolved entries of `D` require; functions run in the caller's context. */
export type UsesServices<D extends Uses> = Effect.Services<
  Extract<D[keyof D], Effect.Effect<any, any, any>>
>;

/** Failures the resolved entries of `D` may raise. */
export type UsesError<D extends Uses> = Effect.Error<
  Extract<D[keyof D], Effect.Effect<any, any, any>>
>;

/** The values a body's entries resolve to before binding. */
export type Resolved<D extends Uses> = { readonly [K in keyof D]: unknown };

const bind: unique symbol = Symbol('bind');

/** Awaits one effect for the current invocation. */
export type Run = <A>(effect: Effect.Effect<A, unknown, unknown>) => Promise<A>;

/** A dependency value that binds itself to each invocation instead of being proxied. */
export type Bindable<T> = { readonly [bind]: (run: Run) => T };

/** Build a dependency value whose awaited form `make` derives from the invocation's runner. */
export function bindable<T>(make: (run: Run) => T): Bindable<T> {
  return { [bind]: make };
}

/** Effect-returning methods become Promise-returning; everything else passes through. */
export type Promisified<S> = 0 extends 1 & S
  ? any
  : S extends Bindable<infer T>
    ? T
    : {
        readonly [K in keyof S]: S[K] extends (...args: infer A) => Effect.Effect<infer V, any, any>
          ? (...args: A) => Promise<V>
          : S[K];
      };

/** How a body sees one `uses` entry. */
type Bound<T> =
  T extends Effect.Effect<any, any, any>
    ? Promisified<Effect.Success<T>>
    : T extends (...args: infer A) => Effect.Effect<infer V, any, any>
      ? (...args: A) => Promise<V>
      : never;

/** What an async body receives: its dependencies, a synchronous transaction and its signal. */
export type AsyncContext<D extends Uses> = {
  readonly [K in keyof D]: Bound<D[K]>;
} & {
  /** Run one synchronous SQLite transaction and return its value or throw a `StudyError`. */
  readonly atomic: <T>(work: (tx: Transaction) => T & SyncResult<T>) => T;
  /** Aborts when the operation that owns this body is interrupted. */
  readonly signal: AbortSignal;
  /** Current time in milliseconds from the caller's Effect clock, so tests can drive it. */
  readonly now: () => number;
  /**
   * Run `work` to completion even if the owner is interrupted meanwhile; the owner stops
   * afterwards. Use it for commit-and-compensate sections that must not stop halfway.
   */
  readonly protect: <T>(work: (context: AsyncContext<D>) => Promise<T>) => Promise<T>;
  /**
   * Run `work` once the owner has settled, whether it succeeded, failed or was interrupted,
   * with a fresh context that interruption cannot stop. Later registrations run first.
   */
  readonly defer: (work: (context: AsyncContext<D>) => Promise<unknown>) => void;
};

/** An `AsyncContext` whose `protect` and `defer` hand their work the owner's context `C`. */
export type NestedContext<D extends Uses, C> = Omit<AsyncContext<D>, 'protect' | 'defer'> & {
  readonly protect: <T>(work: (context: C) => Promise<T>) => Promise<T>;
  readonly defer: (work: (context: C) => Promise<unknown>) => void;
};

/** Context field names that dependency records may not use. */
const reserved = new Set([
  'atomic',
  'signal',
  'now',
  'protect',
  'defer',
  'step',
  'publish',
  'settle',
  'cleanup',
  'deferred',
  'guarded',
  'toolRunner'
]);

const interrupted: unique symbol = Symbol('interrupted');

/** The runner of the invocation each bound context belongs to. */
const runners = new WeakMap<object, Run>();

/** Await `effect` as part of the invocation that owns `context`, inside that context's scope. */
export function runWithin<A>(
  context: AsyncContext<any>,
  effect: Effect.Effect<A, unknown, unknown>
): Promise<A> {
  const run = runners.get(context);

  if (!run) throw new StudyError('internal', 'Context is not bound to an invocation');

  return run(effect);
}

/** Effects marked by `perCall`. */
const callTime = new WeakSet<object>();

/**
 * Mark a dependency to resolve for every call in the caller's context instead of once, for
 * services the runtime supplies beside the owner, such as optional native controls. Its
 * failure becomes the call's failure.
 */
export function perCall<A, E extends StudyError = never>(
  effect: Effect.Effect<A, E, any>
): Effect.Effect<A> {
  const marked = Effect.suspend(() => effect) as Effect.Effect<A>;

  callTime.add(marked);

  return marked;
}

/** Run an async body on one invocation with its dependencies bound to that invocation. */
export type Binding<D extends Uses> = <T>(
  work: (invocation: Invocation, dependencies: Resolved<D>) => Promise<T>
) => Effect.Effect<T, StudyError>;

/**
 * Resolve `uses` for an owner: plain entries once, effect-returning functions as bound calls and
 * `perCall` entries for every run, in the caller's context. `perCall` erases their requirements:
 * they read the caller's context and fail only with `StudyError`.
 */
export function bindUses<D extends Uses>(
  uses: D
): Effect.Effect<Binding<D>, UsesError<D>, UsesServices<D>> {
  checkDependencies(uses);
  const owner: Record<string, Effect.Effect<unknown, unknown, unknown>> = {};
  const call: Record<string, Effect.Effect<unknown, unknown, unknown>> = {};

  for (const [name, entry] of Object.entries(uses)) {
    if (!Effect.isEffect(entry))
      owner[name] = Effect.succeed(
        bindable(
          (run) =>
            (...args: unknown[]) =>
              run((entry as EffectFunction)(...args))
        )
      );
    else (callTime.has(entry) ? call : owner)[name] = entry;
  }

  return Effect.map(Effect.all(owner), (resolved) =>
    boundTo<D>(resolved, Effect.all(call) as Effect.Effect<object, StudyError>)
  ) as Effect.Effect<Binding<D>, UsesError<D>, UsesServices<D>>;
}

/** Bind already resolved dependencies, adding the `perCall` values `call` resolves for each run. */
export function boundTo<D extends Uses>(
  dependencies: object,
  call: Effect.Effect<object, StudyError> = Effect.succeed({})
): Binding<D> {
  return (work) =>
    Effect.flatMap(call, (values) =>
      runAsync((invocation) => work(invocation, { ...dependencies, ...values } as Resolved<D>))
    );
}

/** Values an awaited effect failed with, as opposed to defects or thrown values. */
const failures = new WeakSet<object>();

/**
 * Whether `error` is an expected failure: a `StudyError`, or the typed failure of an awaited
 * dependency or step, which replay may have decoded to a plain `Failure`. Defects are not.
 */
export function isFailure(error: unknown): error is Failure {
  return (
    error instanceof StudyError ||
    (typeof error === 'object' && error !== null && failures.has(error))
  );
}

/**
 * One run of an async body. Every awaited effect runs as its own fiber with the captured
 * context. Once any of them is interrupted, or the owner aborts, the run is dead: later calls
 * reject without running, so neither `catch` nor `finally` can resume work after interruption.
 */
export class Invocation {
  readonly #fibers = new Set<Fiber.Fiber<unknown, unknown>>();
  readonly #finalizers: Effect.Effect<unknown, StudyError>[] = [];
  #dead = false;

  readonly context: Context.Context<never>;
  readonly signal: AbortSignal;

  constructor(context: Context.Context<never>, signal: AbortSignal) {
    this.context = context;
    this.signal = signal;
  }

  get dead() {
    return this.#dead || this.signal.aborted;
  }

  /** Reject with the private sentinel unless this run may still start work. */
  enter() {
    if (!this.dead) return;

    this.#dead = true;

    throw interrupted;
  }

  run<A>(effect: Effect.Effect<A, unknown, unknown>): Promise<A> {
    try {
      this.enter();
    } catch (sentinel) {
      return Promise.reject(sentinel);
    }

    // oxlint-disable-next-line study/effect-runtime-boundary -- The async bridge forks each awaited effect under the captured caller context.
    const fiber = Effect.runForkWith(this.context)(effect as Effect.Effect<A, unknown>);

    this.#fibers.add(fiber);

    return new Promise<A>((resolve, reject) => {
      fiber.addObserver((exit) => {
        this.#fibers.delete(fiber);

        if (Exit.isSuccess(exit)) return resolve(exit.value);

        if (Cause.hasInterruptsOnly(exit.cause)) {
          this.#dead = true;

          return reject(interrupted);
        }

        const error = Cause.squash(exit.cause);

        if (Cause.hasFails(exit.cause) && typeof error === 'object' && error !== null)
          failures.add(error);

        reject(error);
      });
    });
  }

  /** Register cleanup that runs after the body settles, inside the owner's uninterruptible exit. */
  defer(finalizer: Effect.Effect<unknown, StudyError>) {
    this.enter();
    this.#finalizers.push(finalizer);
  }

  /** Interrupt and await every effect still running for this invocation. */
  stop(): Effect.Effect<void> {
    return Effect.suspend(() => Fiber.interruptAll([...this.#fibers]));
  }

  /**
   * Run registered cleanup once, most recent first. Every finalizer runs even when an earlier one
   * fails; a failure is reported and never replaces the body's outcome.
   */
  finalize(): Effect.Effect<void> {
    return Effect.suspend(() =>
      Effect.forEach(
        this.#finalizers.splice(0).reverse(),
        (finalizer) => Effect.catchCause(finalizer, () => recordCleanupFailure()),
        { discard: true }
      )
    );
  }
}

/**
 * Run an async body inside the calling fiber. Rethrowing an awaited failure keeps it as is;
 * any other rejection becomes a normalized `StudyError` failure. Interrupting the caller aborts
 * `signal`, interrupts what the body awaits and waits for the body to settle before cleanup.
 */
export function runAsync<T>(
  body: (invocation: Invocation) => Promise<T> | T
): Effect.Effect<T, StudyError> {
  return Effect.flatMap(Effect.context<never>(), (context) =>
    Effect.uninterruptibleMask((restore) => {
      const owner: { invocation?: Invocation } = {};

      return Effect.flatMap(Effect.exit(restore(settle(body, context, owner))), (exit) =>
        owner.invocation ? Effect.andThen(owner.invocation.finalize(), exit) : exit
      );
    })
  );
}

/** Resume with the body's outcome once it settles; interruption waits for it to settle. */
function settle<T>(
  body: (invocation: Invocation) => Promise<T> | T,
  context: Context.Context<never>,
  owner: { invocation?: Invocation }
) {
  return Effect.callback<T, StudyError>((resume, signal) => {
    const invocation = new Invocation(context, signal);
    const settled = new Promise<T>((resolve) => resolve(body(invocation))).then(
      (value): Effect.Effect<T, StudyError> =>
        invocation.dead ? Effect.interrupt : Effect.succeed(value),
      (error: unknown) =>
        invocation.dead || error === interrupted
          ? Effect.interrupt
          : Effect.fail(isFailure(error) ? asStudyError(error) : normalizeError(error))
    );
    const quiet = settled.then(() => Effect.void);

    owner.invocation = invocation;
    void settled.then((outcome) => resume(Effect.andThen(invocation.stop(), outcome)));

    return Effect.andThen(
      invocation.stop(),
      Effect.callback<void>((done) => {
        void quiet.then(done);
      })
    );
  });
}

/** Run a plain async callback as an effect, for platform APIs that accept effects. */
export function fromAsync<T>(callback: () => Promise<T>): Effect.Effect<T, StudyError> {
  return runAsync(() => callback());
}

/** `value` with each effect-returning member awaited through `run`. */
export function promisified<S>(value: S, run: Run): Promisified<S> {
  if (value === null || typeof value !== 'object') return value as Promisified<S>;

  if (bind in value) return (value as Bindable<Promisified<S>>)[bind](run);

  return new Proxy(value, {
    get(target, key) {
      const member = Reflect.get(target, key, target) as unknown;

      if (typeof member !== 'function') return member;

      return (...args: unknown[]) => {
        const result = (member as (...input: unknown[]) => unknown).apply(target, args);

        return Effect.isEffect(result) ? run(result) : result;
      };
    }
  }) as Promisified<S>;
}

/** Reject dependency names that would shadow the async context. */
export function checkDependencies(uses: Uses) {
  for (const name of Object.keys(uses))
    if (reserved.has(name)) throw new TypeError(`Reserved dependency name ${name}`);
}

/**
 * Bind resolved dependencies and the context members to one invocation. `nest` builds the
 * context that `protect` and `defer` hand to their work, so owners can extend it.
 */
export function asyncContext<D extends Uses>(
  invocation: Invocation,
  dependencies: Resolved<D>
): AsyncContext<D>;

export function asyncContext<D extends Uses, C>(
  invocation: Invocation,
  dependencies: Resolved<D>,
  nest: (inner: Invocation) => C
): NestedContext<D, C>;

export function asyncContext<D extends Uses>(
  invocation: Invocation,
  dependencies: Resolved<D>,
  nest?: (inner: Invocation) => unknown
): AsyncContext<D> {
  const inner = nest ?? ((next: Invocation) => asyncContext<D>(next, dependencies));
  const bound = Object.fromEntries(
    Object.entries(dependencies).map(([name, dependency]) => [
      name,
      promisified(dependency, (effect) => invocation.run(effect))
    ])
  );

  const context = Object.assign(bound, {
    atomic: <T>(work: (tx: Transaction) => T & SyncResult<T>) => {
      invocation.enter();

      return transactionWith<T>(invocation.context, work);
    },
    signal: invocation.signal,
    now: () => {
      invocation.enter();

      return Context.get(invocation.context, Clock.Clock).currentTimeMillisUnsafe();
    },
    protect: <T>(work: (context: unknown) => Promise<T>) =>
      invocation.run(
        // oxlint-disable-next-line study/effect-lazy-boundary -- protect is the bridge's explicit commit-and-compensate section.
        Effect.uninterruptible(runAsync((next) => work(inner(next))))
      ),
    defer: (work: (context: unknown) => Promise<unknown>) =>
      invocation.defer(runAsync((next) => work(inner(next))))
  }) as AsyncContext<D>;

  runners.set(context, (effect) => invocation.run(effect));

  return context;
}
