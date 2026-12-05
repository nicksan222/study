# Reactive RPC client

- Status: Accepted
- Date: 2026-12-04

## Decision

`@study/contracts` declares the browser-safe oRPC contract and validates inputs
and results with Zod. Procedure policies distinguish queries, mutations and
streams. Queries declare the dependency scopes they read. Mutations declare
the scopes they change. Domain errors cross the boundary as `StudyError` and
`ErrorKind`.

The shared application client owns the HTTP transport and the TanStack Query
cache in `apps/client/src/lib/api`. The API exports a typed `client` for direct
calls and `orpc` for typed query and mutation options. Screens use those options
with TanStack Query hooks. The shared link resolves the browser origin or
Tauri's private server. Wire serializers preserve types such as bigint IDs and
dates in calls and cache keys.

The database commits domain writes and their dependency-scope revisions
atomically. The server exposes one change stream per connected application
provider through `system.changes`. Post-commit notifications accelerate
updates, and periodic reconciliation compares committed revisions to recover
missed hints. A different database generation invalidates all scopes after
restore. Change events identify scopes. Query refetches pull the current values
from the database.

The provider consumes change-stream cache activity. The streaming query keeps
one chunk, and the provider invalidates matching queries as changes arrive. A
successful local mutation invalidates the scopes in its contract immediately.
When the change stream connects or reconnects, the client invalidates cached
queries to recover changes from the gap. Observed queries refresh promptly;
other queries refresh when next used. Query failures use typed retry policy,
and the cache drops data for authorization and missing-result failures.
External reads may refresh on an interval while observed. Mutations follow
[Local mutation retry policy](local-mutation-retry-policy.md).

## Rationale

One generated client and shared cache let every screen use the same endpoint
and error definitions as the server. Scope invalidation updates multiple screens
and windows after background work while keeping individual queries independent
from the lifetime of the change stream.

## Accepted tradeoffs

- A coarse scope may invalidate reads whose result has stayed the same.
- Clients converge by refetching committed state. They can skip intermediate
  revisions during coalescing, disconnection or a delayed fetch.
- Each connected application provider owns a change stream and its server-side
  revision reconciliation.
