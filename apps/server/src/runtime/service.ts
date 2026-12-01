/** @file Owns the database, authentication manager, native service runtime, and workflow consumer for one application instance. Acquisition and shutdown are scoped so dependents close before SQLite. */

import { StudyError } from '@study/contracts';
import { Db } from '@study/db';
import {
  AuthManager,
  ManagedBackups,
  ServerContext,
  acquireDatabaseOwnership
} from '@study/server';
import { Cause, Clock, Effect, Exit, Queue, Scope } from 'effect';

import { Auth } from '#server/features/auth/index';

import { backupPolicy } from './backups.ts';
import { initializeDatabaseInfrastructure } from './database.ts';
import { createNativeRuntime, runNative } from './layers.ts';
import { nativeLayers } from './native.ts';
import type { NativeOptions } from './native.ts';
import { Workers } from './workers.ts';

/** Keep typed failures and classify anything else as an internal failure. */
const asStudyError = (message: string) => (cause: unknown) =>
  cause instanceof StudyError ? cause : new StudyError('internal', message, { cause });

/** Finalizers cannot recover from a rejected cleanup, so it becomes a defect. */
const settle = (cleanup: () => Promise<unknown>) =>
  Effect.tryPromise({ try: cleanup, catch: (cause) => cause }).pipe(Effect.orDie);

type OpenPhase = `${'ownership' | 'restore' | 'database' | 'services'}:${'start' | 'complete'}`;

/** Owns the database, native services, and workflow consumer for one application. */

export class App {
  readonly shutdown = new AbortController();
  private closing?: Promise<void>;

  readonly store: ServerContext;
  private readonly auth: AuthManager;
  readonly native: ReturnType<typeof nativeLayers>;
  readonly nativeRuntime: ReturnType<typeof createNativeRuntime>;
  readonly workers: Workers;
  private readonly scope: Scope.Closeable;

  private constructor(
    store: ServerContext,
    auth: AuthManager,
    native: ReturnType<typeof nativeLayers>,
    nativeRuntime: ReturnType<typeof createNativeRuntime>,
    workers: Workers,
    scope: Scope.Closeable
  ) {
    this.store = store;
    this.auth = auth;
    this.native = native;
    this.nativeRuntime = nativeRuntime;
    this.workers = workers;
    this.scope = scope;
  }

  static async open(
    options: NativeOptions & {
      path: string;
      issuer?: string;
      hostId?: string;
      /** Overrides store timestamps only; authentication and workflow scheduling keep live time. */
      timestampClock?: Clock.Clock;
      onPhase?: (phase: OpenPhase) => void;
    }
  ): Promise<App> {
    const report = (phase: OpenPhase) => {
      try {
        options.onPhase?.(phase);
      } catch {
        // Observers cannot change startup, ownership, or resource cleanup.
      }
    };

    report('ownership:start');
    const ownership = await acquireDatabaseOwnership(options.path);

    report('ownership:complete');
    options = { ...options, path: ownership.path };

    const issuer = options.issuer ?? 'https://auth.openai.com';
    let restoredGeneration: string | undefined;

    function* openScope(
      restore: <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>
    ) {
      const scope = yield* Scope.make();

      yield* Scope.addFinalizer(scope, settle(ownership.release));

      function* acquireApplication() {
        let runtime: ReturnType<typeof createNativeRuntime> | undefined;

        const clock = yield* Clock.Clock;

        const auth = yield* Effect.acquireRelease(
          Effect.try({
            try: () =>
              new AuthManager({
                issuer,
                clock,
                fetch: options.fetch,
                saveRefresh: async (previous, token) => {
                  if (!runtime) throw new StudyError('internal', 'Application is not initialized');

                  await runtime.runPromise(
                    Auth.use((account) => account.rotateRefreshToken({ previous, token }))
                  );
                }
              }),
            catch: (cause) => cause
          }),
          (owner) => settle(() => owner.dispose())
        );

        const store = yield* Effect.acquireRelease(
          Effect.tryPromise({
            try: async () => {
              report('database:start');
              await Db.validateInfrastructure(options.path).catch((cause) => {
                throw new StudyError(
                  'unsupported',
                  'Execution infrastructure schema is incompatible',
                  { cause }
                );
              });
              const context = await ServerContext.open(options.path, clock, options.timestampClock);

              try {
                if (restoredGeneration !== undefined)
                  context.rotateRevisionGeneration(restoredGeneration);

                await initializeDatabaseInfrastructure(context.db);
              } catch (cause) {
                context.close();

                throw asStudyError('Database initialization failed')(cause);
              }

              report('database:complete');

              return context;
            },
            catch: (cause) => cause
          }),
          (context) => Effect.sync(() => context.close())
        );

        const queue = yield* Queue.sliding<void>(1);

        let workers: Workers;

        const native = nativeLayers(
          store,
          auth,
          issuer,
          options.hostId,
          {
            started: Effect.sync(() => workers.started),
            start: Effect.tryPromise({
              try: () => workers.start(),
              catch: asStudyError('Workflow worker could not start')
            }),
            stop: Effect.tryPromise({
              try: () => workers.stop(),
              catch: asStudyError('Workflow worker could not stop')
            })
          },
          {
            run: (effect) =>
              Effect.tryPromise({
                try: (signal) => workers.runWorkflow(effect, signal),
                catch: asStudyError('Workflow execution failed')
              }),
            cancel: (input) =>
              Effect.tryPromise({
                try: () => workers.cancelExecution(input),
                catch: asStudyError('Workflow cancellation failed')
              })
          },
          options
        );

        runtime = yield* Effect.acquireRelease(
          Effect.sync(() => createNativeRuntime(native)),
          (owner) => settle(() => owner.dispose())
        );
        // On failed acquisition, flush auth while the runtime and database still exist.
        yield* Scope.addFinalizer(
          scope,
          settle(() => auth.dispose())
        );
        workers = yield* Effect.acquireRelease(
          Effect.sync(() => new Workers(store, native, runtime!, queue)),
          (owner) => settle(() => owner.close())
        );
        yield* Effect.tryPromise({
          try: async () => {
            report('services:start');
            const context = await runtime!.context();

            report('services:complete');

            return context;
          },
          catch: (cause) => cause
        });

        return new App(store, auth, native, runtime, workers, scope);
      }

      const result = yield* Effect.exit(
        restore(Scope.provide(Effect.gen(acquireApplication), scope))
      );

      if (Exit.isFailure(result)) {
        const cleanup = yield* Effect.exit(Scope.close(scope, result));

        return yield* Effect.failCause(
          Exit.isFailure(cleanup) ? Cause.combine(result.cause, cleanup.cause) : result.cause
        );
      }

      return result.value;
    }

    try {
      report('restore:start');
      await ManagedBackups.activate(options.path, backupPolicy);
      restoredGeneration = await ManagedBackups.appliedRevisionGeneration(options.path);
      report('restore:complete');

      return await runNative(
        Effect.uninterruptibleMask((restore) => Effect.gen(() => openScope(restore)))
      );
    } catch (cause) {
      await ownership.release();

      throw cause;
    }
  }

  // fallow-ignore-next-line unused-class-member -- Runtime lifecycle and RPC tests close the inferred App instance.
  close(): Promise<void> {
    if (this.closing) return this.closing;

    const stopped = this.workers.close();

    const closing = Promise.resolve().then(() => this.release(stopped));

    this.closing = closing;
    this.shutdown.abort();
    void closing.catch(() => {
      if (this.closing === closing) this.closing = undefined;
    });

    return closing;
  }

  private async release(stopped: Promise<void>) {
    const errors: unknown[] = [];

    await this.native.backups.close();

    try {
      await stopped;
    } catch (error) {
      errors.push(error);
    }

    try {
      await this.nativeRuntime.runPromise(Auth.use((auth) => auth.prepareShutdown()));
    } catch (error) {
      errors.push(error);
    }

    // Refresh persistence calls the Auth service, so its runtime and SQLite must remain alive.

    try {
      await this.auth.dispose();
    } catch (error) {
      errors.push(error);

      throw new AggregateError(
        errors,
        'Credential cleanup failed; application close can be retried'
      );
    }

    try {
      await runNative(Scope.close(this.scope, Exit.void));
    } catch (error) {
      errors.push(error);
    }

    if (errors.length) throw new AggregateError(errors, 'Application cleanup failed');
  }
}
