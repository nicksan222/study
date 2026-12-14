---
name: sqlite-persistence
description: Use when working on schema, queries, migrations or data integrity in Study's single SQLite database.
---

# One SQLite database

- Start in `packages/server/src/core/database` for the connection, migration and transaction
  APIs. Drizzle owns the schema, including the outbox, dependency revisions and
  durable workflow tables.
- Put feature queries in private repositories. Feature services coordinate writes through
  `DatabaseService` transactions and keep synchronous transaction callbacks free of I/O.
- Bind every parameter. Commit domain writes, dependency revisions and durable outbox
  intent together. Publish change hints after commit.
- Define tables in domain files under `packages/server/src/core/database/schema`. Run
  `bun gen` for Drizzle Kit generation and `bun gen:check` to verify drift.
- Store preferences under the feature's existing scope and keys through its service.
- Use isolated real SQLite through the repository test fixtures. Run
  `bun run --filter @study/server test:database` for database coverage.
- The database suite seeds every Drizzle table with `drizzle-seed`. New tables join the
  final batch automatically. For constraints that need coordinated values or a particular
  write order, add refinements in `packages/server/test/database/fixtures/seed-schema.ts`.
  Keep SQLite triggers and foreign keys enabled.
