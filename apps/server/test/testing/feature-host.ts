/** @file Runs feature layers over one test database and awaits their effects as promises. */
import type { createTestDatabase } from '@study/db/testing';
import { Database, promisified, ServerContext } from '@study/server';
import type { Promisified } from '@study/server';
import { Layer, ManagedRuntime } from 'effect';
import type { Context, Effect } from 'effect';

type Location = Awaited<ReturnType<typeof createTestDatabase>>;

export type Clocks = {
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
