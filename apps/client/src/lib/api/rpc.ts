/** React facade over the contract: live queries, one-shot reads and independent mutations. */
import type {
  AnySchema,
  ContractProcedure,
  ErrorMap,
  InferContractRouterOutputs,
  InferSchemaOutput,
  Meta
} from '@orpc/contract';
import { contract, isRetryable, policyOf, StudyError } from '@study/contracts';
import type { Contract, Failure, Kinded } from '@study/contracts';
import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore
} from 'react';
import type { ReactNode } from 'react';

import type { RpcTransport } from './client.ts';
import { toStudyError } from './errors.ts';
import type { LiveEvent } from './live.ts';

export type AsyncResult<A, E> =
  | { readonly _tag: 'Initial'; readonly waiting: boolean }
  | { readonly _tag: 'Success'; readonly value: A; readonly waiting: boolean }
  | {
      readonly _tag: 'Failure';
      readonly error: E;
      /** The last successful value, unless the failure revoked access to it. */
      readonly previous: { readonly value: A } | undefined;
      readonly waiting: boolean;
    };

export interface LiveState<A> {
  readonly result: AsyncResult<A, StudyError>;
  /** The value may not reflect the latest commit: a refresh, failure or reconnect is pending. */
  readonly stale: boolean;
  readonly disconnected: boolean;
}

export interface LivePolicy {
  readonly retryDelayMs: number;
  readonly retryMaxDelayMs: number;
  /** Failed snapshots matching this are subscribed again with exponential backoff. */
  readonly retryable: (error: StudyError) => boolean;
  /** Failures matching this drop the previously shown value. */
  readonly unauthorized: (error: StudyError) => boolean;
}

const defaultPolicy: LivePolicy = {
  retryDelayMs: 500,
  retryMaxDelayMs: 30_000,
  retryable: (error) => isRetryable(error.kind),
  unauthorized: (error) => error.kind === 'auth' || error.kind === 'not_found'
};

function studyErrorFrom(failure: Failure): StudyError {
  return new StudyError(failure.kind, failure.message, {
    retryAfterMs: failure.retryAfterMs,
    ...(failure.resource ? { resource: failure.resource } : {})
  });
}

const connectionLost = () => new StudyError('transient', 'Live connection lost');

function waitingFrom<A, E>(result: AsyncResult<A, E>): AsyncResult<A, E> {
  return result.waiting ? result : { ...result, waiting: true };
}

/** Stable identity for structurally equal inputs, including bigints and key order. */
export function canonicalInput(value: unknown): string {
  if (value === undefined) return 'undefined';

  if (typeof value === 'bigint') return `bigint:${value}`;

  if (value instanceof Date) return `date:${value.toISOString()}`;

  if (value === null || typeof value !== 'object') return JSON.stringify(value);

  if (Array.isArray(value)) return `[${value.map(canonicalInput).join(',')}]`;

  return `{${Object.entries(value)
    .filter(([, item]) => item !== undefined)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, item]) => `${JSON.stringify(key)}:${canonicalInput(item)}`)
    .join(',')}}`;
}

/** One live subscription shared by every component reading the same procedure and input. */
class QueryStore {
  private state: LiveState<unknown> = {
    result: { _tag: 'Initial', waiting: true },
    stale: true,
    disconnected: false
  };
  private readonly listeners = new Set<() => void>();
  private close: (() => void) | undefined;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private failures = 0;

  constructor(
    private readonly transport: RpcTransport,
    private readonly path: readonly string[],
    private readonly input: unknown,
    private readonly policy: LivePolicy,
    private readonly release: () => void
  ) {}

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);

    if (this.listeners.size === 1 && !this.close && !this.retryTimer) this.start();

    return () => {
      this.listeners.delete(listener);
      // React may resubscribe in the same task; keep the socket subscription across it.
      queueMicrotask(() => {
        if (this.listeners.size > 0) return;

        this.stop();
        this.release();
      });
    };
  };

  readonly getSnapshot = () => this.state;

  readonly retry = () => {
    this.stop();
    this.failures = 0;
    this.set({ ...this.state, result: waitingFrom(this.state.result), stale: true });

    if (this.listeners.size > 0) this.start();
  };

  private start(): void {
    this.close = this.transport.watch(this.path, this.input, this.receive);
  }

  private stop(): void {
    clearTimeout(this.retryTimer);
    this.retryTimer = undefined;
    this.close?.();
    this.close = undefined;
  }

  private readonly receive = (event: LiveEvent) => {
    const previous = this.previousValue();

    switch (event._tag) {
      case 'Heartbeat':
        return;
      case 'Refreshing':
        return this.set({
          result: waitingFrom(this.state.result),
          stale: true,
          disconnected: false
        });
      case 'Disconnected':
        return this.set({
          result: { _tag: 'Failure', error: connectionLost(), previous, waiting: true },
          stale: true,
          disconnected: true
        });
    }

    if (event.result._tag === 'Success') {
      this.failures = 0;

      return this.set({
        result: { _tag: 'Success', value: event.result.success, waiting: false },
        stale: false,
        disconnected: false
      });
    }

    const error = studyErrorFrom(event.result.failure);
    const retrying = this.policy.retryable(error);

    this.set({
      result: {
        _tag: 'Failure',
        error,
        previous: this.policy.unauthorized(error) ? undefined : previous,
        waiting: retrying
      },
      stale: true,
      disconnected: false
    });

    if (!retrying) return;

    this.stop();
    const delay = Math.min(
      this.policy.retryMaxDelayMs,
      Math.max(
        error.retryAfterMs ?? 0,
        this.policy.retryDelayMs * 2 ** Math.min(this.failures++, 16)
      )
    );

    this.retryTimer = setTimeout(() => {
      this.retryTimer = undefined;

      if (this.listeners.size > 0) this.start();
    }, delay);
  };

  private previousValue(): { readonly value: unknown } | undefined {
    const { result } = this.state;

    if (result._tag === 'Success') return { value: result.value };

    return result._tag === 'Failure' ? result.previous : undefined;
  }

  private set(state: LiveState<unknown>): void {
    this.state = state;

    for (const listener of this.listeners) listener();
  }
}

class RpcContextValue {
  private readonly stores = new Map<string, QueryStore>();

  constructor(
    readonly transport: RpcTransport,
    private readonly policy: LivePolicy
  ) {}

  query(path: readonly string[], input: unknown): QueryStore {
    const key = `${path.join('.')}:${canonicalInput(input)}`;
    let store = this.stores.get(key);

    if (!store) {
      store = new QueryStore(this.transport, path, structuredClone(input), this.policy, () => {
        if (this.stores.get(key) === store) this.stores.delete(key);
      });
      this.stores.set(key, store);
    }

    return store;
  }
}

const RpcContext = createContext<RpcContextValue | null>(null);

const MutationContext = createContext<unknown>(undefined);

let imperative: RpcTransport | undefined;

/** Composition owns server discovery and security context; replacing the transport isolates all reads. */
export function RpcProvider({
  transport,
  policy = defaultPolicy,
  children
}: {
  readonly transport: RpcTransport;
  readonly policy?: LivePolicy;
  readonly children?: ReactNode;
}) {
  const context = useMemo(() => new RpcContextValue(transport, policy), [transport, policy]);

  return createElement(
    RpcContext.Provider,
    { value: context },
    createElement(MutationContext.Provider, { value: transport }, children)
  );
}

/** Configure route-loader reads and one-shot calls at the application host boundary. */
export function configureRpcTransport(transport: RpcTransport) {
  imperative = transport;

  return () => {
    if (imperative === transport) imperative = undefined;
  };
}

/** The mounted transport; client-side owners keyed by it are isolated per connection. */
export function useRpcScope(): RpcTransport {
  return useRpcContext().transport;
}

function transportForRead(): RpcTransport {
  if (!imperative) throw new Error('RPC transport is not configured');

  return imperative;
}

function useRpcContext(): RpcContextValue {
  const context = useContext(RpcContext);

  if (!context) throw new Error('RpcProvider is required');

  return context;
}

function presentation<A, E>(result: AsyncResult<A, E>) {
  const common = {
    result,
    isPending: result._tag === 'Initial',
    isLoading: result._tag === 'Initial',
    isFetching: result.waiting,
    isError: result._tag === 'Failure',
    isSuccess: result._tag === 'Success'
  };

  if (result._tag === 'Initial')
    return { ...common, status: 'pending' as const, data: undefined, error: undefined };

  if (result._tag === 'Failure')
    return {
      ...common,
      status: 'error' as const,
      data: result.previous?.value,
      error: result.error
    };

  return { ...common, status: 'success' as const, data: result.value, error: undefined };
}

/** Mutation failures are always `StudyError`; unexpected rejections become `internal`. */
function mutationError(error: unknown): StudyError {
  return error instanceof StudyError
    ? error
    : new StudyError('internal', error instanceof Error ? error.message : 'Mutation failed', {
        cause: error
      });
}

/** Every call runs independently; only the latest call sets the result and a failure is never replayed. */
export function useIndependentMutation<I, A>(invoke: (input: I) => Promise<A>) {
  const [result, setResult] = useState<AsyncResult<A, StudyError>>(() => ({
    _tag: 'Initial',
    waiting: false
  }));
  const [pending, setPending] = useState(0);
  const [variables, setVariables] = useState<I>();
  const sequence = useRef(0);
  const context = useContext(MutationContext);
  const contextRef = useRef(context);
  const generation = useRef(0);

  if (contextRef.current !== context) {
    contextRef.current = context;
    generation.current++;
    sequence.current++;
    setResult({ _tag: 'Initial', waiting: false });
    setVariables(undefined);
    setPending(0);
  }

  const mutateAsync = useCallback(
    async (input: I): Promise<A> => {
      const identity = ++sequence.current;
      const ownerGeneration = generation.current;

      setVariables(() => input);
      setPending((count) => count + 1);
      setResult(waitingFrom);

      try {
        const value = await invoke(input);

        if (identity === sequence.current) setResult({ _tag: 'Success', value, waiting: false });

        return value;
      } catch (cause) {
        const error = mutationError(cause);

        if (identity === sequence.current)
          setResult((current) => ({
            _tag: 'Failure',
            error,
            previous: current._tag === 'Success' ? { value: current.value } : undefined,
            waiting: false
          }));

        throw error;
      } finally {
        if (ownerGeneration === generation.current) setPending((count) => count - 1);
      }
    },
    [invoke]
  );
  const mutate = useCallback(
    (input: I): Promise<A> => {
      const execution = mutateAsync(input);

      void execution.catch(() => {});

      return execution;
    },
    [mutateAsync]
  );
  const reset = useCallback(() => {
    sequence.current++;
    setResult({ _tag: 'Initial', waiting: false });
    setVariables(undefined);
  }, []);

  return {
    ...presentation(result),
    isPending: pending > 0,
    pending,
    variables,
    mutate,
    mutateAsync,
    reset
  };
}

/** An independent mutation over any promise-returning action; rejections become `StudyError`. */
export function usePromiseMutation<Output, Input = void>(run: (input: Input) => Promise<Output>) {
  const invoke = useCallback(
    (input: Input) =>
      run(input).catch((cause: unknown) => {
        throw toStudyError(cause);
      }),
    [run]
  );

  return useIndependentMutation(invoke);
}

const disabledState: LiveState<never> = {
  result: { _tag: 'Initial', waiting: false },
  stale: true,
  disconnected: false
};

const disabled = {
  subscribe: () => () => {},
  getSnapshot: () => disabledState,
  retry: () => {}
};

type Source = Pick<QueryStore, 'subscribe' | 'getSnapshot' | 'retry'>;

function queryState<A>(state: LiveState<A>, source: Source) {
  return {
    ...presentation(state.result),
    stale: state.stale,
    disconnected: state.disconnected,
    retry: source.retry,
    refetch: source.retry
  };
}

type QueryOptions = { readonly enabled?: boolean };

type CallOptions = { readonly signal?: AbortSignal };

function bind(path: readonly string[], kind: 'query' | 'mutation'): object {
  const read = (input: unknown, options?: CallOptions) =>
    transportForRead().call(path, input, options);

  if (kind === 'query')
    return {
      read,
      useQuery(input: unknown, options?: QueryOptions) {
        const context = useRpcContext();
        const source: Source =
          input === undefined || options?.enabled === false ? disabled : context.query(path, input);
        const state = useSyncExternalStore(
          source.subscribe,
          source.getSnapshot,
          source.getSnapshot
        );

        return queryState(state, source);
      },
      useQueries(inputs: readonly unknown[]) {
        const context = useRpcContext();
        const identity = canonicalInput(inputs);
        const snapshot = useRef({ identity, inputs });

        if (snapshot.current.identity !== identity) snapshot.current = { identity, inputs };

        const stableInputs = snapshot.current.inputs;
        const sources = useMemo(
          () =>
            stableInputs.map((input): Source =>
              input === undefined ? disabled : context.query(path, input)
            ),
          [context, stableInputs]
        );
        const combined = useMemo(() => {
          let last: readonly LiveState<unknown>[] = [];

          return {
            subscribe: (listener: () => void) => {
              const closes = sources.map((source) => source.subscribe(listener));

              return () => {
                for (const close of closes) close();
              };
            },
            getSnapshot: () => {
              const next = sources.map((source) => source.getSnapshot());

              if (next.length !== last.length || next.some((state, index) => state !== last[index]))
                last = next;

              return last;
            }
          };
        }, [sources]);
        const states = useSyncExternalStore(
          combined.subscribe,
          combined.getSnapshot,
          combined.getSnapshot
        );

        return states.map((state, index) => queryState(state, sources[index]!));
      }
    };

  return {
    call: read,
    useMutation() {
      const { transport } = useRpcContext();
      const invoke = useMemo(() => (input: unknown) => transport.call(path, input), [transport]);
      return useIndependentMutation(invoke);
    }
  };
}

type QueryState<A> = ReturnType<typeof presentation<A, StudyError>> & {
  readonly stale: boolean;
  readonly disconnected: boolean;
  readonly retry: () => void;
  readonly refetch: () => void;
};

type MutationState<I, A> = ReturnType<typeof presentation<A, StudyError>> & {
  readonly variables?: I;
  readonly reset: () => void;
  readonly pending: number;
  readonly mutate: (input: I) => Promise<A>;
  readonly mutateAsync: (input: I) => Promise<A>;
};

export interface QueryEndpoint<I, O> {
  readonly read: (input: I, options?: CallOptions) => Promise<O>;
  readonly useQuery: (input: I | undefined, options?: QueryOptions) => QueryState<O>;
  readonly useQueries: (inputs: readonly (I | undefined)[]) => QueryState<O>[];
}

export interface MutationEndpoint<I, O> {
  readonly call: (input: I, options?: CallOptions) => Promise<O>;
  readonly useMutation: () => MutationState<I, O>;
}

/** Inputs are the decoded schema shape, so identifiers must already be branded. */
export type Inputs = {
  readonly [F in keyof Contract]: {
    readonly [P in keyof Contract[F]]: Contract[F][P] extends ContractProcedure<
      infer I,
      AnySchema,
      ErrorMap,
      Meta
    >
      ? InferSchemaOutput<I>
      : never;
  };
};

type Outputs = InferContractRouterOutputs<Contract>;

type Facade = {
  readonly [F in keyof Contract & keyof Inputs & keyof Outputs]: {
    readonly [
      P in keyof Contract[F] & keyof Inputs[F] & keyof Outputs[F]
    ]: Contract[F][P] extends Kinded<'mutation'>
      ? MutationEndpoint<Inputs[F][P], Outputs[F][P]>
      : QueryEndpoint<Inputs[F][P], Outputs[F][P]>;
  };
};

/** Reflection preserves the contract keys; the assertion bridges mapped types and Object.fromEntries. */
export const rpc = Object.fromEntries(
  Object.entries(contract).map(([feature, procedures]) => [
    feature,
    Object.fromEntries(
      Object.entries(procedures).map(([name, procedure]) => [
        name,
        bind([feature, name], policyOf(procedure).kind)
      ])
    )
  ])
) as Facade;
