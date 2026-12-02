import { StudyRpc } from '@study/contracts';
import { snapshotValues } from '@study/contracts/testing';
import { createTestDatabase } from '@study/db/testing';
import type { Database } from '@study/server';
import { createTestResources } from '@study/testing/resources';
import { createTestApi, test as baseTest } from '@study/testing/vitest';
import { Effect, Exit, Scope } from 'effect';
import type { Layer } from 'effect';

import { makeStudyClient } from '#server/client/index';

import { openFeature } from './feature-host.ts';
import type { Clocks } from './feature-host.ts';
import { createServerFixture } from './fixture.ts';
import { inTestPhase } from './progress.ts';
import { createVoiceMock } from './voice.ts';

type AppOptions = Parameters<Awaited<ReturnType<typeof createServerFixture>>['openApp']>[0];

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
