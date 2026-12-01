/** @file Builds native Effect RPC handlers that forward to feature services by tag and map StudyError at the wire. */

import { encodeFailure, StudyError } from '@study/contracts';
import type { Failure } from '@study/contracts';
import { EndpointPolicy } from '@study/contracts';
import { Context, Effect, Option, Stream, Queue } from 'effect';
import type { Layer, Scope } from 'effect';
import type { RpcGroup } from 'effect/rpc';
import { Rpc, RpcSchema } from 'effect/rpc';

import { LiveQueries } from '#server/platform/database/live-queries';
import type { Dependencies } from '#server/platform/definitions/async-bridge';
import {
  asyncContext,
  checkDependencies,
  runAsync
} from '#server/platform/definitions/async-bridge';
import type { Waiting } from '#server/platform/definitions/define-service';

type LiveServices<R extends Rpc.Any> =
  Extract<R['_tag'], `${string}.live`> extends never ? never : LiveQueries;

// Native RPC already accepts StudyError structurally as Failure. The only extra
// result form is an effect that acquires a stream before native RPC consumes it.
type InitializedStream<A> =
  A extends Stream.Stream<infer V, infer E, infer R>
    ? A | Effect.Effect<Stream.Stream<V, E, R>, E, R>
    : A;

type Handlers<R extends Rpc.Any> = {
  readonly [Current in R as Current['_tag'] extends `${string}.live` ? never : Current['_tag']]: (
    ...args: Parameters<Rpc.ToHandlerFn<Current>>
  ) => Rpc.WrapperOr<InitializedStream<Rpc.ResultFrom<Current, any>>>;
};

type NativeResult<A> =
  A extends Rpc.Wrapper<infer V>
    ? Rpc.Wrapper<NativeResult<V>>
    : A extends Effect.Effect<Stream.Stream<infer V, infer SE, infer SR>, infer E, infer R>
      ? Stream.Stream<V, SE | E, SR | R>
      : A;

type NativeHandlers<H> = {
  [K in keyof H]: H[K] extends (...args: infer A) => infer V
    ? (...args: A) => NativeResult<V>
    : never;
};

function failure<E>(error: E): Exclude<E, StudyError> | Failure {
  return error instanceof StudyError ? encodeFailure(error) : (error as Exclude<E, StudyError>);
}

function mapResult(
  streaming: boolean,
  result: Effect.Effect<unknown, unknown, unknown> | Stream.Stream<unknown, unknown, unknown>
) {
  if (Stream.isStream(result)) return Stream.mapError(result, failure);

  if (streaming) {
    return Stream.unwrap(
      Effect.map(result, (value) =>
        Queue.isDequeue(value)
          ? Stream.fromQueue(value)
          : (value as Stream.Stream<unknown, unknown, unknown>)
      )
    ).pipe(Stream.mapError(failure));
  }

  return Effect.mapError(result, failure);
}

type Resolved<D extends Dependencies> = { readonly [K in keyof D]: Effect.Success<D[K]> };

type Tag<R extends Rpc.Any> = Exclude<R['_tag'], `${string}.live`>;

/** The service member a tag `namespace.operation` names, when `namespace` is a dependency. */
type Target<Name, D> = Name extends `${infer Namespace}.${infer Operation}`
  ? Namespace extends keyof D
    ? Operation extends keyof Effect.Success<D[Namespace]>
      ? Effect.Success<D[Namespace]>[Operation]
      : never
    : never
  : never;

/** Operations that take at most the payload and return the contract result forward as is. */
type Forwards<Current extends Rpc.Any, D> = [Target<Current['_tag'], D>] extends [never]
  ? false
  : Target<Current['_tag'], D> extends (...args: infer A) => unknown
    ? A extends readonly [] | readonly [unknown]
      ? Target<Current['_tag'], D> extends (
          payload: Rpc.Payload<Current>
        ) => Rpc.WrapperOr<InitializedStream<Rpc.ResultFrom<Current, any>>>
        ? true
        : false
      : false
    : false;

type Forwarded<R extends Rpc.Any, D> = {
  readonly [
    Current in R as Current['_tag'] extends Tag<R>
      ? Forwards<Current, D> extends true
        ? Current['_tag']
        : never
      : never
  ]: Target<Current['_tag'], D>;
};

/** Handlers a dependency-bound RPC must still write: every tag that cannot forward. */
type BoundHandlers<R extends Rpc.Any, D> = Omit<Handlers<R>, keyof Forwarded<R, D>> &
  Partial<Pick<Handlers<R>, keyof Forwarded<R, D> & keyof Handlers<R>>>;

type Complete<R extends Rpc.Any, D, H> = H & Omit<Forwarded<R, D>, keyof H>;

/** Reported when a handler-less group has a tag that cannot forward to a dependency. */
interface AllTagsForward {
  readonly 'every tag must forward to a dependency operation': never;
}

type Exact<R extends Rpc.Any, H> = H & Record<Exclude<keyof H, R['_tag']>, never>;

/** An optional dependency: the service when it is provided, otherwise `undefined`. */
export function optional<I, S>(tag: Context.Key<I, S>): Effect.Effect<S | undefined> {
  return Effect.map(Effect.serviceOption(tag), Option.getOrUndefined);
}

export function defineRpc<R extends Rpc.Any, H extends Handlers<R>, E, Init>(
  group: RpcGroup.RpcGroup<R>,
  makeHandlers: Effect.Effect<Exact<R, H>, E, Init>
): ReturnType<typeof rpcLayer<R, H, E, Init>>;

/**
 * Bind RPC handlers to named dependencies acquired once, in declaration order. A tag
 * `namespace.operation` without a handler forwards its payload to the `operation` of the
 * `namespace` dependency; `waiting` turns plain async bodies into handlers.
 */
export function defineRpc<
  R extends Rpc.Any,
  const D extends Dependencies,
  H extends BoundHandlers<R, D>
>(
  group: RpcGroup.RpcGroup<R>,
  uses: D,
  handlers: (services: Resolved<D>, waiting: Waiting<D>) => Exact<R, H>
): ReturnType<
  typeof rpcLayer<R, Complete<R, D, H>, Effect.Error<D[keyof D]>, Effect.Services<D[keyof D]>>
>;

/** Bind a group whose every tag forwards its payload to a dependency operation. */
export function defineRpc<R extends Rpc.Any, const D extends Dependencies>(
  group: RpcGroup.RpcGroup<R>,
  uses: D & (Record<never, never> extends BoundHandlers<R, D> ? unknown : AllTagsForward)
): ReturnType<
  typeof rpcLayer<
    R,
    Complete<R, D, Record<never, never>>,
    Effect.Error<D[keyof D]>,
    Effect.Services<D[keyof D]>
  >
>;

export function defineRpc(
  group: RpcGroup.RpcGroup<any>,
  uses: Dependencies | Effect.Effect<any, any, any>,
  handlers?: (services: any, waiting: Waiting<Dependencies>) => any
) {
  if (Effect.isEffect(uses)) return rpcLayer(group, uses);

  checkDependencies(uses as Dependencies);

  return rpcLayer(
    group,
    Effect.map(Effect.all(uses as Dependencies), (services: Record<string, unknown>) =>
      forward(group, services, handlers?.(services, waitingWith(services)) ?? {})
    )
  );
}

function waitingWith(services: Record<string, unknown>): Waiting<Dependencies> {
  return (work) =>
    (...args) =>
      runAsync((invocation) => work(asyncContext(invocation, services), ...args));
}

/** Add a payload-forwarding handler for every tag the feature did not write. */
function forward(
  group: RpcGroup.RpcGroup<any>,
  services: Record<string, unknown>,
  handlers: Record<string, unknown>
) {
  const complete = { ...handlers };

  for (const tag of group.requests.keys()) {
    if (tag.endsWith('.live') || tag in complete) continue;

    const separator = tag.indexOf('.');
    const service = services[tag.slice(0, separator)] as Record<string, unknown> | undefined;
    const operation = tag.slice(separator + 1);

    if (separator < 0 || typeof service?.[operation] !== 'function')
      throw new TypeError(`Missing RPC handler: ${tag}`);

    complete[tag] = (payload: unknown) =>
      (service[operation] as (payload: unknown) => unknown)(payload);
  }

  return complete;
}

/** Build scoped native RPC handlers and translate only StudyError at the wire boundary. */
function rpcLayer<R extends Rpc.Any, H, E, Init>(
  group: RpcGroup.RpcGroup<R>,
  makeHandlers: Effect.Effect<H, E, Init>
): Layer.Layer<
  Rpc.ToHandler<R>,
  E,
  Exclude<Init, Scope.Scope> | RpcGroup.HandlersServices<R, NativeHandlers<H>> | LiveServices<R>
> {
  const handlers = Effect.map(makeHandlers, (input) => {
    const mapped = Object.fromEntries(
      Object.entries(input as Record<string, unknown>).map(([tag, handler]) => {
        // The public mapped type checks each tag against its native payload and result.
        const invoke = handler as (
          ...args: readonly unknown[]
        ) => Rpc.WrapperOr<
          Effect.Effect<unknown, unknown, unknown> | Stream.Stream<unknown, unknown, unknown>
        >;
        const request = group.requests.get(tag);

        if (!Rpc.isRpc(request)) throw new TypeError(`Unknown RPC handler: ${tag}`);

        const streaming = RpcSchema.isStreamSchema(request.successSchema);
        const mapResponse = (result: Parameters<typeof mapResult>[1]) =>
          mapResult(streaming, result);

        return [tag, (...args: readonly unknown[]) => Rpc.wrapMap(invoke(...args), mapResponse)];
      })
    );

    for (const [tag, request] of group.requests) {
      if (!tag.endsWith('.live')) continue;

      const policy = Context.getOrUndefined(request.annotations, EndpointPolicy);

      if (policy?.kind !== 'query') continue;

      const unaryTag = tag.slice(0, -5);
      const invoke = mapped[unaryTag];

      if (!invoke) throw new TypeError(`Missing snapshot handler: ${unaryTag}`);

      mapped[tag] = (...args: readonly unknown[]) =>
        Stream.unwrap(
          Effect.map(LiveQueries, (live) =>
            live.watch(
              policy.dependencies,
              Effect.suspend(() => {
                // Snapshot execution belongs to the live-query scope; unary RPC
                // scheduling options must not make its subscription uninterruptible.
                const result = Rpc.unwrap(invoke(...args));

                if (!Effect.isEffect(result))
                  throw new TypeError(`Live snapshot must return an Effect: ${unaryTag}`);

                return result;
              }),
              policy.refresh === 'external'
            )
          )
        );
    }

    // Object.entries loses the association between the tag and its checked handler.
    return mapped as RpcGroup.HandlersFrom<R>;
  });

  return group.toLayer(handlers) as Layer.Layer<
    Rpc.ToHandler<R>,
    E,
    Exclude<Init, Scope.Scope> | RpcGroup.HandlersServices<R, NativeHandlers<H>> | LiveServices<R>
  >;
}
