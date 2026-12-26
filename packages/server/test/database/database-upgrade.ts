/**
 * `bun run database-upgrade <base-ref>` checks that the current migrations keep the data an
 * older revision wrote:
 *
 * 1. Extract `<base-ref>` and seed a snapshot with that revision's own `seedSnapshot()`.
 * 2. Start the current application on a copy of the snapshot and use the projects API.
 * 3. Compare the copy with the snapshot: every original row must still be there, with the
 *    same value in each column both revisions share. New rows are allowed.
 */
import 'reflect-metadata';
import { $ } from 'bun';
import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';

import { Db } from '#core/database/bun';

import { createTestApp } from '../testing/create-test-app.ts';
import { temporaryTestDirectory } from '../testing/support/resources.ts';

type Seeding = typeof import('./fixtures/seeding.ts');

const repositoryRoot = Bun.fileURLToPath(new URL('../../../../', import.meta.url));

const seedingModule = 'packages/server/test/database/fixtures/seeding.ts';

const schemaModule = 'packages/server/src/core/database/schema.ts';

async function main(ref: string | undefined) {
  if (!ref) throw new TypeError('Usage: bun run database-upgrade <base-ref>');

  await using work = await temporaryTestDirectory({
    directory: `${repositoryRoot}target`,
    prefix: 'database-upgrade-'
  });
  const snapshot = `${work.path}/original.db`;

  const seeded = await seedWithRevision(ref, `${work.path}/base`, snapshot);

  if (!seeded) {
    console.warn(`${ref} has no registered seeders; nothing to upgrade from.`);

    return;
  }

  await verifyUpgrade(snapshot, `${work.path}/upgraded.db`);
}

/**
 * Seed `snapshot` with the seeders of revision `ref`, extracted into `directory`.
 * Returns false when that revision predates the seeders.
 */
async function seedWithRevision(ref: string, directory: string, snapshot: string) {
  await extractRevision(ref, directory);

  const seeding = await importSeeding(directory);

  if (!seeding) return false;

  await seeding.seedSnapshot(snapshot);

  return true;
}

async function extractRevision(ref: string, directory: string) {
  const commit = await $`git rev-parse --verify --end-of-options ${`${ref}^{commit}`}`
    .cwd(repositoryRoot)
    .text();

  await $`mkdir -p ${directory}`;
  // The seeders read no LFS file, and smudging would download every screenshot baseline in turn.
  await $`GIT_LFS_SKIP_SMUDGE=1 git archive ${commit.trim()} | tar -xf - -C ${directory}`.cwd(
    repositoryRoot
  );
}

async function importSeeding(directory: string): Promise<Seeding | undefined> {
  const file = Bun.file(`${directory}/${seedingModule}`);
  const hasSeeders =
    (await file.exists()) && (await file.text()).includes('export async function seedSnapshot');

  if (!hasSeeders) return undefined;

  await $`bun install --frozen-lockfile`.cwd(directory);

  // Seeders register, and run, in the order their table modules are first evaluated. Loading
  // the schema entry first declares them in its order, not one the seeding module's other
  // imports happen to reach them in.
  await import(Bun.pathToFileURL(`${directory}/${schemaModule}`).href);

  return import(Bun.pathToFileURL(file.name!).href);
}

/**
 * Start the current application on a copy of `snapshot` at `upgraded`, then fail if any
 * snapshot row was lost. Returns the projects the API listed after startup.
 */
export async function verifyUpgrade(snapshot: string, upgraded: string) {
  await Bun.write(upgraded, Bun.file(snapshot));

  const projects = await useProjectsApi(upgraded);
  const lost = await withDatabase(upgraded, (db) => lostRows(db, snapshot));

  if (lost.length) throw new Error(`Migration lost seeded data:\n${lost.join('\n')}`);

  return projects;
}

async function useProjectsApi(databasePath: string) {
  await using app = await createTestApp({ databasePath });

  const { items } = await app.client.projects.list({ limit: 1 });

  await app.client.projects.create({ name: 'After upgrade' });

  return items;
}

export async function withDatabase<T>(path: string, use: (db: Db) => T): Promise<T> {
  const db = await Db.openSnapshot(path);

  try {
    return use(db);
  } finally {
    db.close();
  }
}

/**
 * Describe every table of the `original` database whose rows did not all survive in `db`,
 * comparing only the columns both databases share.
 */
export function lostRows(db: Db, original: string): string[] {
  db.orm.run(sql`ATTACH DATABASE ${original} AS original`);

  return tableNames(db, 'original').flatMap((table) => {
    const current = new Set(columnNames(db, 'main', table));

    // A migration may retire a table; only rows it held are lost.
    if (!current.size) {
      const dropped = countRows(db, table);

      return dropped ? [`${table}: table dropped with ${dropped} row(s)`] : [];
    }

    const shared = columnNames(db, 'original', table).filter((column) => current.has(column));
    const lost = countLostRows(db, table, shared);

    return lost ? [`${table}: ${lost} row(s) missing or changed`] : [];
  });
}

/** Rows of `original.<table>` with no identical row, over `columns`, in `main.<table>`. */
function countLostRows(db: Db, table: string, columns: string[]) {
  const select = sql.join(
    columns.map((column) => sql.identifier(column)),
    sql`, `
  );
  const name = sql.identifier(table);

  const { lost } = db.orm.get<{ lost: number }>(sql`
    SELECT count(*) AS lost FROM (
      SELECT ${select} FROM original.${name}
      EXCEPT
      SELECT ${select} FROM main.${name}
    )`)!;

  return lost;
}

function countRows(db: Db, table: string) {
  return db.orm.get<{ rows: number }>(
    sql`SELECT count(*) AS rows FROM original.${sql.identifier(table)}`
  )!.rows;
}

function tableNames(db: Db, schema: 'main' | 'original') {
  return names(
    db,
    sql`SELECT name FROM ${sql.identifier(schema)}.sqlite_schema
      WHERE type = 'table' AND name NOT GLOB 'sqlite_*' ORDER BY name`
  );
}

function columnNames(db: Db, schema: 'main' | 'original', table: string) {
  return names(db, sql`SELECT name FROM pragma_table_info(${table}, ${schema})`);
}

function names(db: Db, query: SQL) {
  return db.orm.all<{ name: string }>(query).map(({ name }) => name);
}

if (import.meta.main) await main(Bun.argv[2]);
