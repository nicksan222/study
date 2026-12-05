# Durable background work

- Status: Accepted
- Date: 2026-12-04

## Decision

Use `@nestjs/workflows` in the private Bun application process. A feature
registers its `@Workflow` providers and owns the meaning of its steps and
outcomes. The shared engine in `core/workflows` persists execution state,
completed steps, schedules and signals through its SQLite store. Use stable workflow and
step identities and validate persisted inputs and outputs.

### Admission and recovery

Admit work durably when it must outlive the initiating request. Commit the
typed outbox event with the requesting domain change. The dispatcher discovers
pending events on startup and wakes on committed change hints. A `@StartsOn`
workflow uses a deterministic execution ID for its event and subscription.
Commit workflow admission with its delivery receipt. An `@OnOutboxEvent`
handler can receive the same event again if it was interrupted before its
receipt, so its actions must be replay-safe.

Closing a view leaves admitted work running. Application shutdown stops local
execution, and startup resumes eligible work using persisted step results.
Recovering an accepted workflow does not replay its initiating client command.
See [Local mutation retry policy](local-mutation-retry-policy.md).

Bound retries by failure kind and attempt count. Provider work that waits for
configuration records its observed auth and settings revisions. Committed
configuration changes send a durable signal, with revision reconciliation on
startup and periodically while running. An external attempt interrupted
before its result is persisted may run again. Report unsupported definitions
with a typed outcome and allow the user to request a fresh run.

### Publication, cancellation and retention

Persist cancellation intent and fence publication against current domain
authority. Check cancellation, deletion and supersession in the transaction
that writes the result. A workflow cannot recreate content that has been
deleted or superseded. Report cancellation once the defined local obligations
finish. Remote work may continue after local interruption.

Persist authoritative progress and terminal outcomes. Transient deltas can
stream independently. Reconnect reads the persisted snapshot. Retire
execution data according to its feature's deletion and retention rules.

### Database and resources

Drizzle owns domain, outbox, dependency revisions and workflow tables in one
SQLite database. The application fences independent owners of each database
file. Startup migrates the database before enabling consumers. Backup captures
a consistent SQLite snapshot, including schema history and pending work.
Restore validates the replacement before writers and workers resume.

Bound dispatch batches, task fanout, concurrent work and individual resources.
Release permits on cancellation or failure. Keep waits and external I/O outside
synchronous database transactions.

## Rationale

The embedded workflow engine fits a local desktop application. Durable steps
preserve completed work across process boundaries. Transactional outbox delivery
joins workflow admission to domain state, and publication guards preserve
feature ownership when execution resumes.

## Accepted tradeoffs

- Work stops while the application process is closed.
- An unknown provider attempt can be repeated, incur usage and return a different
  result.
- Stable workflow and step identities, cancellation races and restore behavior
  require real SQLite and runtime tests.
