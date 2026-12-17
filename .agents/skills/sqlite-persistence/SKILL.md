---
name: sqlite-persistence
description: Use when working on schema, queries, migrations or data integrity in Study's single SQLite database.
---

# One SQLite database

- Start in `packages/server/src/core/database` for the connection, migration and transaction
  APIs. Drizzle owns the schema, including the outbox, dependency revisions and
  durable workflow tables.
- Put feature queries in private repositories. They import tables from `#schema` and the
  database APIs from `#core/database`. Feature services coordinate writes through
  `DatabaseService` transactions. Await every query and nested savepoint, and keep network
  I/O outside transactions.
- Bind every parameter. Commit domain writes, dependency revisions and durable outbox
  intent together. Publish change hints after commit.
- Define each table in its own file under `packages/server/src/core/database/schema`,
  named after its SQL table, and export its `defineSeeder` (or `defineReferenceData` for
  vocabularies) beside it; `study/table-definition` enforces this. Seeders take parent
  rows, not ids: declare each foreign key as a typed `reference.required`/`optional` and
  put values that satisfy checks in `values`. Directory helpers live in `shared.ts`. Run
  `bun gen` for Drizzle Kit generation and `bun gen:check` to verify drift.
- Store preferences under the feature's existing scope and keys through its service.
- Use isolated real SQLite through the repository test fixtures. Run
  `bun run --filter @study/server test:database` for database coverage.
- Every table file exports the `defineSeeder` for its table, which registers itself.
  `seedDatabase` in `test/database/fixtures/seeding.ts` runs every registered seeder, and
  `test/database/seeders.test.ts` fails for any table left empty, with the seeder's error.
  Express coordinated values with typed references, `align`, `states` and `completes` on
  the seeder rather than per-table setup in tests.
  Keep SQLite triggers and foreign keys enabled.
- Run `bun run database-upgrade <base-ref>` to seed a snapshot with the base revision's
  seeders, start the application on a copy, and require every row of every original table
  to survive with its shared columns unchanged. Pull requests run this against the base SHA.
  A migration that deliberately rewrites or removes rows needs its own test of the expected
  transformation.
