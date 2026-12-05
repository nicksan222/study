# Reactive RPC client

- Status: Accepted
- Date: 2026-12-04

## Decision

Use oRPC over HTTP and TanStack Query for shared application state. Zod schemas
and typed query, mutation and stream policies live in `packages/contracts`.
Components use the `orpc` utilities from `apps/client/src/lib/api`.

```tsx
const sources = useQuery(orpc.sources.list.queryOptions({ input }));
const rename = useMutation(orpc.sources.rename.mutationOptions());
```

Imperative calls and route loaders use the same typed API. The client owns the
query cache and transport. The host boundary resolves the browser origin or the
private Tauri server. Wire serializers preserve values such as bigint IDs and
dates in calls and cache keys. Local drafts and interaction state belong to React.

Each read declares the scopes that can change its answer, including membership,
ordering and dependent data. A successful mutation invalidates its declared
change scopes centrally. Feature components leave cache invalidation to that
integration. Individually ordered streams, such as progress, use their declared
stream procedures.

### Committed changes

A transaction advances durable revisions for the scopes it changes. After
commit, the server publishes a hint. Each connected provider consumes `system.changes`, keeping the latest event.
The server reconciles committed revisions periodically to recover missed hints. Clients invalidate
queries whose declared read scopes intersect the change. Reconnect invalidates
all queries so the client converges on current state. Database replacement
changes the revision generation and invalidates every scope.

TanStack Query shares reads with identical procedure inputs, refetches observed
queries, and applies bounded retry to transient failures. The shared cache clears
data on authorization and missing-resource failures. Queries backed by external
systems have an explicit refresh policy. Client transport failures retain
canonical `StudyError` semantics.

Mutations have independent results and automatic retries are disabled. The
[Local mutation retry policy](local-mutation-retry-policy.md) governs an unknown
outcome. Successful mutations report completion or durable acceptance as defined
by their contracts. Refresh and progress have their own lifecycles.

## Rationale

One contract covers validation, wire types and cache dependencies. Shared
invalidation lets background jobs and other windows update what the user sees
through the same policy as changes made from the current view.

## Accepted tradeoffs

- Coarse dependency scopes may refresh reads unaffected by a particular change.
- Refresh is asynchronous. A committed write may complete before related screens
  render their updated data.
- Each connected provider owns a change stream. Reconnect refreshes cached reads
  even if their revisions did not change.
