# Feature services and repositories

- Status: Accepted
- Date: 2026-12-04

## Decision

A feature's Nest module registers its controllers, services, repositories and
other providers. The module exports its public service for other features.
Controllers translate transport inputs and delegate to their own feature service.
The shared RPC boundary validates the Zod contract and translates failures into
`StudyError` and `ErrorKind`.

Services own application behavior, including authorization, transaction
boundaries and coordination across providers. A feature's Drizzle queries live
in its private repositories. A repository accepts the caller's `Transaction`
capability and keeps filtering, ordering and bounds in SQL. A caller expresses
required, optional and paginated reads as distinct domain behavior where needed.

Services group related writes, revision advances and durable outbox intents in
one transaction. Cross-feature operations that need atomic writes call the other
feature's public service with the caller's transaction. The database capability
expires at the end of its callback. Transactions are synchronous and exclude
external I/O. Work that requires I/O captures or claims the needed state in a
transaction, performs the I/O separately and revalidates the target when writing
its result.

Oxlint enforces server placement, provider import edges, repository ownership
and transaction usage. TypeScript checks provider and transaction types. Tests
using real SQLite verify rollback, predicates and feature behavior.

## Rationale

Private repositories keep database access local to the feature that knows the
required predicates and invariants. Passing a transaction through the exported
service lets two features coordinate an atomic write while retaining independent
persistence ownership.

## Accepted tradeoffs

- Cross-feature transactional operations need explicit public service methods.
- Query semantics depend on the feature and require tests against real database
  state. The repository boundary checks placement and dependencies.
