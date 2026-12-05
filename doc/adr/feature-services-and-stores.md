# Feature services and stores

- Status: Accepted
- Date: 2026-12-04

## Decision

NestJS feature modules register their controllers, services and private repositories.
Controllers implement the oRPC contract and call their local services. Shared
transport validates requests and maps failures. Services own application
decisions, authorization and transaction boundaries. Cross-feature operations
use explicitly exported services. Repositories own Drizzle access and respect
feature table ownership when writing shared data.

### Queries

Use descriptive repository methods with typed inputs and return values. Express
filters, ordering, identity, scope, archive predicates and collection bounds in
the database query. Declare absence in the method's return type. The owning
service translates absence to a canonical `StudyError` when the operation
requires a result.

### Transactions

Keep database operations synchronous. Group related writes, revision increments
and durable outbox intent in one transaction. Where a transaction spans features,
use public synchronous service participants with the caller's transaction.
Finish network calls and asynchronous processing outside the transaction. Writes
that publish work validate current authority and operation scope in the
publication transaction. Capture or claim the exact work scope before I/O, and
revalidate the target when recording the result.

## Rationale

Keeping database access in repositories makes query behavior and ownership
visible. Services can enforce feature rules and coordinate related writes across
features without exposing each feature's persistence details.

## Accepted tradeoffs

- Cross-feature operations need explicitly designed transaction participants.
- Types and lint protect the boundary. Real SQLite tests establish query
  semantics, transaction ordering and rollback.
