/** In-memory transports for component tests, addressed by `feature.procedure` tags. */
import type { InferContractRouterInputs, InferContractRouterOutputs } from '@orpc/contract';
import { contract, encodeFailure, policyOf, procedureAt, StudyError } from '@study/contracts';
import type { Contract, Failure } from '@study/contracts';
import { useLayoutEffect } from 'react';
import type { ReactNode } from 'react';

import type { RpcTransport } from './client.ts';
import type { LiveListener } from './live.ts';
import { configureRpcTransport, RpcProvider } from './rpc.ts';
import type { LivePolicy } from './rpc.ts';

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

/** Snapshot fixtures by tag; any unplanned operation fails. */
export type RpcFixtureValues = { readonly [E in Entries as E['tag']]?: E['output'] };

/** Typed handler signatures for every procedure, by tag. */
export type StudyClient = {
  readonly [E in Entries as E['tag']]: (input: E['input']) => Promise<E['output']>;
};

type ScenarioHandlers = {
  readonly [E in Entries as E['tag']]?: (input: E['input']) => E['output'] | Promise<E['output']>;
};

const testPolicy: LivePolicy = {
  retryDelayMs: 100,
  retryMaxDelayMs: 100,
  retryable: () => false,
  unauthorized: (error) => error.kind === 'auth' || error.kind === 'not_found'
};

function failureOf(error: unknown): Failure {
  if (error instanceof StudyError)
    return encodeFailure({
      kind: error.kind,
      message: error.message,
      retryAfterMs: error.retryAfterMs,
      ...(error.resource ? { resource: error.resource } : {})
    });

  return {
    kind: 'internal',
    message: error instanceof Error ? error.message : String(error),
    retryAfterMs: null
  };
}

async function validated(path: readonly string[], value: unknown): Promise<unknown> {
  const schema = procedureAt(contract, path)?.['~orpc'].outputSchema;

  if (!schema) return value;

  const result = await schema['~standard'].validate(value);

  if (result.issues) throw new StudyError('internal', `Invalid test output for ${path.join('.')}`);

  return result.value;
}

/** Every mutation refreshes every live watch, as a server commit would. */
export function rpcTestTransport(read: (tag: string, input: unknown) => Promise<unknown>) {
  const observers = new Set<() => Promise<void>>();
  const run = async (path: readonly string[], input: unknown) =>
    validated(path, await read(path.join('.'), input));
  const transport: RpcTransport = {
    async call(path, input) {
      const procedure = procedureAt(contract, path);

      try {
        return await run(path, input);
      } catch (error) {
        throw error instanceof StudyError
          ? error
          : new StudyError('internal', failureOf(error).message);
      } finally {
        if (procedure && policyOf(procedure).kind === 'mutation')
          void Promise.all([...observers].map((refresh) => refresh()));
      }
    },
    watch(path, input, listener: LiveListener) {
      let active = true;
      let pending = false;
      let dirty = false;
      const snapshot = async () => {
        try {
          const success = await run(path, input);

          if (active) listener({ _tag: 'Snapshot', result: { _tag: 'Success', success } });
        } catch (error) {
          if (active)
            listener({ _tag: 'Snapshot', result: { _tag: 'Failure', failure: failureOf(error) } });
        }
      };
      const refresh = async () => {
        if (!active) return;

        dirty = true;

        // A pending read may never resolve; later refreshes queue behind it.
        if (pending) return;

        pending = true;

        try {
          while (active && dirty) {
            dirty = false;
            await snapshot();
          }
        } finally {
          pending = false;
        }
      };

      observers.add(refresh);
      void refresh();

      return () => {
        active = false;
        observers.delete(refresh);
      };
    }
  };
  const notify = () => Promise.all([...observers].map((refresh) => refresh()));

  function Wrapper({ children }: { readonly children: ReactNode }) {
    useLayoutEffect(() => configureRpcTransport(transport), []);

    return (
      <RpcProvider transport={transport} policy={testPolicy}>
        {children}
      </RpcProvider>
    );
  }

  return { transport, notify, wrapper: Wrapper, activeSubscriptions: () => observers.size };
}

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
