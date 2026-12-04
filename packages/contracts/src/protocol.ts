/** Procedure builders that attach the read dependencies or write scopes of every endpoint. */
import { isContractProcedure, oc } from '@orpc/contract';
import type { AnyContractProcedure, AnyContractRouter, AnySchema } from '@orpc/contract';

import type { Failure } from './errors.ts';

export const allDependencies = [
  'sources',
  'materials',
  'pages',
  'projects',
  'notes',
  'learning',
  'recordings',
  'settings',
  'auth',
  'themes',
  'system',
  'integrations',
  'workflows'
] as const;

export type DependencyScope = (typeof allDependencies)[number];

type Scopes = readonly [DependencyScope, ...DependencyScope[]];

export type QueryPolicy = {
  readonly kind: 'query';
  readonly dependencies: Scopes;
  /** `external` queries also re-run on every reconciliation tick. */
  readonly refresh: 'database' | 'external';
};

export type MutationPolicy = {
  readonly kind: 'mutation';
  readonly changes: Scopes | 'external';
};

export type Policy = QueryPolicy | MutationPolicy;

type ProcedureMeta = { readonly policy?: Policy };

const procedure = oc.$meta<ProcedureMeta>({});

declare const procedureKind: unique symbol;

/** Type-only marker so clients can tell queries from mutations without reading meta. */
export type Kinded<K extends Policy['kind']> = { readonly [procedureKind]?: K };

export function query<I extends AnySchema, O extends AnySchema>(
  input: I,
  output: O,
  policy: Omit<QueryPolicy, 'kind'>
) {
  const built = procedure
    .meta({ policy: { kind: 'query', ...policy } })
    .input(input)
    .output(output);

  return built as typeof built & Kinded<'query'>;
}

export function mutation<I extends AnySchema, O extends AnySchema>(
  input: I,
  output: O,
  policy: Omit<MutationPolicy, 'kind'>
) {
  const built = procedure
    .meta({ policy: { kind: 'mutation', ...policy } })
    .input(input)
    .output(output);

  return built as typeof built & Kinded<'mutation'>;
}

export function policyOf(procedure: AnyContractProcedure): Policy {
  const policy = (procedure['~orpc'].meta as ProcedureMeta).policy;

  if (!policy) throw new TypeError('Procedure has no query or mutation policy');

  return policy;
}

/** Resolve a dotted path such as `projects.list` to its contract procedure. */
export function procedureAt(
  router: AnyContractRouter,
  path: readonly string[]
): AnyContractProcedure | undefined {
  let node: unknown = router;

  for (const segment of path) {
    if (node === null || typeof node !== 'object' || !Object.hasOwn(node, segment))
      return undefined;

    node = (node as Record<string, unknown>)[segment];
  }

  return isContractProcedure(node) ? node : undefined;
}

export type LiveResult<A> =
  | { readonly _tag: 'Success'; readonly success: A }
  | { readonly _tag: 'Failure'; readonly failure: Failure };

/** Heartbeats establish transport liveness without pretending an old snapshot became fresh. */
export type LiveFrame<A> =
  | { readonly _tag: 'Snapshot'; readonly result: LiveResult<A> }
  | { readonly _tag: 'Heartbeat' }
  | { readonly _tag: 'Refreshing' };

/** Client messages on the live socket; inputs use the oRPC serializer so bigints survive. */
export type LiveClientMessage =
  | {
      readonly event: 'subscribe';
      readonly data: {
        readonly id: number;
        readonly path: readonly string[];
        readonly input: unknown;
      };
    }
  | { readonly event: 'unsubscribe'; readonly data: { readonly id: number } };

/** Server messages on the live socket; frames use the oRPC serializer. */
export type LiveServerMessage = { readonly id: number; readonly frame: unknown };

export const livePath = '/rpc/live';

export const rpcPath = '/rpc';
