# Durable background work

- Status: Accepted
- Date: 2026-12-04

## Decision

Study uses `@nestjs/workflows` in the embedded application server. Features
register `@Workflow` providers and define their steps, retry policies,
publication and progress. `core/workflows` supplies the SQLite store to the
workflow engine. Drizzle owns the schema for instances, journals, attempts,
schedules, signals and the domain data they affect.

### Admission and recovery

Work that outlives its initiating request has durable admission. A feature
commits its domain intent and typed outbox event in one synchronous transaction
before acknowledging admission. The dispatcher discovers `@StartsOn` workflow
triggers and `@OnOutboxEvent` handlers. It drains pending events at startup and
on committed changes. Persisted delivery identities combine the event ID,
subscription identity and versions. A workflow start commits the instance and
its delivery receipt together. A handler records its receipt after successful
execution and may receive the event again after failure or interruption.

The worker runs while the server is running. SQLite retains admitted instances
and step results across shutdown. Restart resumes eligible work under the
installed definition and reuses recorded successful steps. Keep workflow names
and step identities stable, and validate inputs and saved results at their
boundaries. Incompatible state must fail visibly. Recovery resumes admitted
work without replaying the initiating client mutation.

### Cancellation and publication

Record explicit cancellation as durable workflow state. Feature publication
checks cancellation, deletion and supersession in the transaction that commits
the result. Already committed results remain committed. Local interruption
propagates through the workflow cancellation signal. An external provider may
finish or charge for an interrupted request, and an attempt interrupted before
its result was persisted can be repeated after recovery.

Persist progress that must survive reconnect. Transient deltas may be streamed
while the operation runs. Bound concurrency, dispatch batches, trigger depth
and fanout, and retry attempts. Complete external work outside SQLite write
transactions.

### Database lifecycle

Database ownership fences concurrent server processes for the same file. Startup
initializes the Drizzle schema before workflows and outbox consumers start.
Backups capture the database, outbox, workflow state and schema history together.
Restore activates the replacement before the server opens the database and
resumes work.

## Rationale

The embedded workflow engine owns execution, while a transactional store keeps
its journal with the domain records it coordinates. Stable event delivery and
publication checks give each feature control over what it admits and which
results it can still publish after recovery.

## Accepted tradeoffs

- The SQLite store implements the workflow engine's persistence interface and
  must be verified when the engine changes that contract.
- Work pauses while the application process is stopped. An application update
  may require an explicit retry of work with an incompatible definition.
- Recovery can repeat an external attempt whose outcome was unknown to Study.
