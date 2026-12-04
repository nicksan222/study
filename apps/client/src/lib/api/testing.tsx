/** In-memory server links for component tests, addressed by `feature.procedure` tags. */
import type { ClientLink } from '@orpc/client';
import type { InferContractRouterInputs, InferContractRouterOutputs } from '@orpc/contract';
import { contract, policyOf, procedureAt, StudyError } from '@study/contracts';
import type { Contract } from '@study/contracts';
import { notifyManager } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';

import { client, configureRpcTransport, orpc } from './client.ts';
import { ApiProvider, linkQueryClient } from './provider.tsx';
import { createQueryClient, invalidateChange } from './query-client.ts';

export { client, orpc };

type Inputs = InferContractRouterInputs<Contract>;

type Outputs = InferContractRouterOutputs<Contract>;

type Entries = {
  [F in keyof Inputs & string]: {
    [P in keyof Inputs[F] & string]: {
      readonly tag: `${F}.${P}`;
      readonly input: Inputs[F][P];
      readonly output: F extends keyof Outputs
        ? P extends keyof Outputs[F]
          ? Outputs[F][P]
          : never
        : never;
    };
  }[keyof Inputs[F] & string];
}[keyof Inputs & string];

export type RpcTag = Entries['tag'];

/** Fixed outputs by tag; any unplanned call fails. */
export type RpcFixtureValues = { readonly [E in Entries as E['tag']]?: E['output'] };

/** Typed handler signatures for every procedure, by tag. */
export type StudyClient = {
  readonly [E in Entries as E['tag']]: (input: E['input']) => Promise<E['output']>;
};

type ScenarioHandlers = {
  readonly [E in Entries as E['tag']]?: (input: E['input']) => E['output'] | Promise<E['output']>;
};

const changesTag = 'system.changes';

// Results reach components in the same microtask turn, so a test can assert right after `act`.
notifyManager.setScheduler(queueMicrotask);

async function validated(path: readonly string[], value: unknown): Promise<unknown> {
  const procedure = procedureAt(contract, path);

  if (!procedure || policyOf(procedure).kind === 'stream') return value;

  const schema = procedure['~orpc'].outputSchema;

  if (!schema) return value;

  const result = await schema['~standard'].validate(value);

  if (result.issues) throw new StudyError('internal', `Invalid test output for ${path.join('.')}`);

  return result.value;
}

/** A change stream that opens at once and stays silent until `signal` aborts. */
function idle(signal: AbortSignal | undefined): AsyncIterable<never> {
  return {
    [Symbol.asyncIterator]: () => ({
      next: () =>
        new Promise<never>((_resolve, reject) => {
          signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
        })
    })
  };
}

/** A query cache for tests: failures surface at once instead of retrying. */
export function createTestQueryClient(): QueryClient {
  const queryClient = createQueryClient();
  const defaults = queryClient.getDefaultOptions();

  queryClient.setDefaultOptions({
    ...defaults,
    queries: { ...defaults.queries, retry: false, gcTime: Infinity }
  });

  return queryClient;
}

/**
 * A fake server: `read` answers every call, a mutation refreshes the reads its policy changes,
 * and `notify` refreshes every read, as a server commit would.
 */
export function rpcTestTransport(read: (tag: string, input: unknown) => Promise<unknown>) {
  const queryClient = createTestQueryClient();
  const transport: ClientLink<object> = {
    async call(path, input, options) {
      const tag = path.join('.');

      if (tag === changesTag) return idle(options.signal);

      const procedure = procedureAt(contract, path);
      const policy = procedure ? policyOf(procedure) : undefined;

      try {
        return await validated(path, await read(tag, input));
      } catch (error) {
        throw error instanceof StudyError
          ? error
          : new StudyError('internal', error instanceof Error ? error.message : String(error));
      } finally {
        console.error('DBG fin', tag, policy?.kind, queryClient.getQueryCache().getAll().map((q) => q.queryKey.join('.') + ':' + q.getObserversCount() + ':' + q.state.fetchStatus));
        if (policy?.kind === 'mutation') void invalidateChange(queryClient, policy.changes);
      }
    }
  };

  linkQueryClient(transport, queryClient);

  function Wrapper({ children }: { readonly children: ReactNode }) {
    return (
      <ApiProvider transport={transport} queryClient={queryClient}>
        {children}
      </ApiProvider>
    );
  }

  return {
    transport,
    queryClient,
    wrapper: Wrapper,
    /** Route module-level calls (outside a wrapper) through this fake. */
    configure: () => configureRpcTransport(transport),
    /** Refetch every observed query and wait for the results. */
    notify: () => queryClient.invalidateQueries(),
    /** Queries some component still observes. */
    activeSubscriptions: () =>
      queryClient
        .getQueryCache()
        .getAll()
        .filter((query) => query.getObserversCount() > 0).length
  };
}

export type RpcTestTransport = ReturnType<typeof rpcTestTransport>;

export function rpcValuesTransport(values: RpcFixtureValues) {
  return rpcTestTransport(async (tag) => {
    if (!Object.hasOwn(values, tag))
      throw new StudyError('unsupported', `Unexpected test RPC: ${tag}`);

    return Reflect.get(values, tag);
  });
}

export function rpcHandlersTransport(handlers: ScenarioHandlers) {
  return rpcTestTransport(async (tag, input) => {
    const handler: unknown = Reflect.get(handlers, tag);

    if (typeof handler !== 'function')
      throw new StudyError('unsupported', `Unexpected test RPC: ${tag}`);

    return handler(input);
  });
}

/** Per-test state with explicit declarations and end-of-test verification of missing setup. */
export function createRpcScenario() {
  const values: Record<string, unknown> = {};
  const handlers: Record<string, unknown> = {};
  const unexpected: Error[] = [];
  const fixture = rpcTestTransport(async (tag, input) => {
    const handler = handlers[tag];

    if (typeof handler === 'function') return handler(input);

    if (Object.hasOwn(values, tag)) return values[tag];

    const error = new StudyError('unsupported', `Unplanned test RPC: ${tag}`);

    unexpected.push(error);

    throw error;
  });
  const given = (next: RpcFixtureValues) => {
    for (const [tag, value] of Object.entries(next)) {
      values[tag] = value;
      delete handlers[tag];
    }
  };

  return {
    ...fixture,
    given,
    handle(next: ScenarioHandlers) {
      for (const [tag, handler] of Object.entries(next)) {
        handlers[tag] = handler;
        delete values[tag];
      }
    },
    async update(next: RpcFixtureValues) {
      given(next);
      await fixture.notify();
    },
    verify() {
      if (unexpected.length)
        throw new AggregateError(
          unexpected,
          `Unplanned test RPC: ${unexpected.map((error) => error.message).join(', ')}`
        );
    }
  };
}
