---
name: sqlite-persistence
description: Use when working on schema, queries, migrations or data integrity in Study's local Turso library.
---

# Local Turso storage

- Start in `packages/server/src/core/database` for the connection, migration and transaction
  APIs. Drizzle owns the schema, including the outbox, dependency revisions and
  durable workflow tables.
- Put feature queries in private repositories. Feature services coordinate writes through
  `DatabaseService` transactions. Await every query and nested savepoint. Keep network I/O outside transactions.
- Bind every parameter. Commit domain writes, dependency revisions and durable outbox
  intent together. Publish change hints after commit.
- Define tables in domain files under `packages/server/src/core/database/schema`. Run
  `bun gen` for Drizzle Kit generation and `bun gen:check` to verify drift.
- Keep credentials and installation identity in the local-only device database.
- Store preferences under the feature's existing scope and keys through its service.
- Use isolated real SQLite through the repository test fixtures. Run
  `bun run --filter @study/server test:database` for database coverage.
- A new table needs a writer in `packages/server/test/database/fixtures`: extend a
  `populate-*.ts` step so its owning service leaves a row there. `populated-database.test.ts`
  fails for any table of the schema left empty and not listed in `unpopulatedTables`.
- A migration must carry existing rows. `bun run database-upgrade <base-ref>` populates a
  database at that revision and applies this checkout's migrations to it; the Database CI job
  runs it against each pull request's base.
