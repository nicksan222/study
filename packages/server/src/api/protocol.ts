/** Procedure builders that attach the read dependencies or write scopes of every endpoint. */
import { eventIterator, isContractProcedure, oc } from '@orpc/contract';
import type { AnyContractProcedure, AnyContractRouter, AnySchema } from '@orpc/contract';
import { z } from 'zod';

export const allDependencies = [
  'sources',
  'materials',
  'pages',
  'projects',
  'notes',
  'learning',
  'recordings',
  'shorts',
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

/** A server-sent event sequence; it reads no cached state, so it is never invalidated. */
export type StreamPolicy = { readonly kind: 'stream' };

export type Policy = QueryPolicy | MutationPolicy | StreamPolicy;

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

/** A procedure whose output is an event iterator of `event` values. */
export function stream<I extends AnySchema, E extends AnySchema>(input: I, event: E) {
  const built = procedure
    .meta({ policy: { kind: 'stream' } })
    .input(input)
    .output(eventIterator(event));

  return built as typeof built & Kinded<'stream'>;
}

/** One committed change: the scopes it wrote, or a change outside the database. */
export const changeSchema = z.union([
  z.array(z.enum(allDependencies)).min(1),
  z.literal('external')
]);

export type Change = z.infer<typeof changeSchema>;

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

export const rpcPath = '/rpc';
