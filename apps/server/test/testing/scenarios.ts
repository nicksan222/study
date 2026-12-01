import { StudyRpc } from '@study/contracts';
import { snapshotValues } from '@study/contracts/testing';
import { createTestDatabase } from '@study/db/testing';
import { Database, promisified, ServerContext } from '@study/server';
import type { Promisified } from '@study/server';
import { createTestResources } from '@study/testing/resources';
import { createTestApi, test as baseTest } from '@study/testing/vitest';
import { Effect, Exit, Layer, ManagedRuntime, Scope } from 'effect';
import type { Context } from 'effect';

import { makeStudyClient } from '#server/client/index';

import { createServerFixture } from './fixture.ts';
import { inTestPhase } from './progress.ts';
import { createVoiceMock } from './voice.ts';

type Location = Awaited<ReturnType<typeof createTestDatabase>>;

type AppOptions = Parameters<Awaited<ReturnType<typeof createServerFixture>>['openApp']>[0];

type Clocks = {
  readonly clock?: ConstructorParameters<typeof ServerContext>[1];
  readonly timestampClock?: ConstructorParameters<typeof ServerContext>[2];
};

/**
 * Feature layers over one database context, awaited as plain promises. `reopen` closes the
 * context and rebuilds the layers on the same file, as a process restart would.
 */
export async function openFeature<Out, E>(
  location: Location,
  layer: Layer.Layer<Out, E, Database>,
  { clock, timestampClock }: Clocks = {}
) {
  const open = async () => {
    const context = new ServerContext(await location.open(), clock, timestampClock);
    const runtime = ManagedRuntime.make(
      layer.pipe(Layer.provideMerge(Layer.succeed(Database, { store: context })))
    );

    return { context, runtime };
  };
  let current = await open();
  const close = async () => {
    try {
      await current.runtime.dispose();
    } finally {
      current.context.close();
    }
  };

  return {
    location,
    get context() {
      return current.context;
    },
    run: <A, X>(effect: Effect.Effect<A, X, Out | Database>) => current.runtime.runPromise(effect),
    /** The service with each Effect-returning operation awaited on this runtime. */
    async use<S extends object>(key: Context.Key<Out, S>): Promise<Promisified<S>> {
      const { runtime } = current;
      const service = await runtime.runPromise(key);

      return promisified(service, (effect) =>
        runtime.runPromise(effect as Effect.Effect<never, unknown, Out | Database>)
      );
    },
    async reopen() {
      await close();
      current = await open();
    },
    close
  };
}

const runner = baseTest.unit.stable
  .extend('voice', ({ task: _task }, { onCleanup }) => {
    const voice = createVoiceMock();

    onCleanup(() => voice[Symbol.dispose]());

    return voice;
  })
  .extend('resources', async ({ task: _task }, { onCleanup }) => {
    const resources = await createServerFixture();

    onCleanup(() => inTestPhase('fixture-cleanup', () => resources.close()));

    return resources;
  })
  .extend('db', async ({ resources }) => resources.openDb())
  .extend('databases', async ({ task: _task }, { onCleanup }) => {
    const owner = createTestResources();

    onCleanup(() => owner.close());

    return async (migrationsFolder?: string) => {
      const database = await createTestDatabase(migrationsFolder);
      const owned = owner.manage({ close: database.cleanup });
      const db = await database.open();

      try {
        const { initializeDatabaseInfrastructure } = await import('#server/runtime/database');

        await initializeDatabaseInfrastructure(db);
      } finally {
        db.close();
      }

      return {
        dir: database.dir,
        path: database.path,
        prepare: database.prepare,
        open: database.open,
        cleanup: owned.close,
        [Symbol.asyncDispose]: owned.close
      };
    };
  })
  .extend('feature', async ({ databases }, { onCleanup }) => {
    const owner = createTestResources();

    onCleanup(() => owner.close());

    return async <Out, E>(layer: Layer.Layer<Out, E, Database>, clocks?: Clocks) =>
      owner.manage(await openFeature(await databases(), layer, clocks));
  })
  .extend('server', async ({ resources }) => {
    let app = await resources.openApp();

    return {
      ...resources,
      get app() {
        return app;
      },
      get store() {
        return app.store;
      },
      get run() {
        return app.nativeRuntime.runPromise.bind(app.nativeRuntime);
      },
      /** Close the application and open it again on the same database, as a restart would. */
      reopen: async (options?: AppOptions) => {
        await app.close();
        app = await resources.openApp(options);
      }
    };
  })
  .extend('rpc', async ({ server, resources }, { onCleanup }) => {
    const { serve } = await import('#server/runtime/server');
    const connect = async () => {
      const endpoint = resources.manage(await serve(server.app));
      const scope = Scope.makeUnsafe();
      const client = await Effect.runPromise(
        Scope.provide(makeStudyClient(StudyRpc, { baseUrl: endpoint.url }), scope)
      );

      return { endpoint, scope, client };
    };
    let current = await connect();
    const close = async () => {
      const closing = createTestResources();

      closing.defer(() => current.endpoint.close());
      closing.defer(() => Effect.runPromise(Scope.close(current.scope, Exit.void)));
      await closing.close();
    };

    onCleanup(() => Effect.runPromise(Scope.close(current.scope, Exit.void)));

    return {
      get app() {
        return server.app;
      },
      get server() {
        return current.endpoint;
      },
      get url() {
        return current.endpoint.url;
      },
      get client() {
        return current.client;
      },
      runPromise: <A, E>(effect: Effect.Effect<A, E, Scope.Scope>) =>
        Effect.runPromise(Scope.provide(effect, current.scope)),
      close,
      /** Restart the application, optionally with new options, behind a fresh endpoint and client. */
      reopen: async (options?: AppOptions) => {
        await close();
        await server.reopen(options);
        current = await connect();
      }
    };
  })
  .extend('createServerFixture', { scope: 'worker' }, () => createServerFixture)
  .extend('snapshotValues', { scope: 'worker' }, () => snapshotValues);

/** Server tests expose shared unit fixtures and lazily acquired server fixtures. */
export const test = {
  unit: baseTest.unit,
  server: createTestApi(runner)
};
