import 'reflect-metadata';
import { $ } from 'bun';
import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';

import { Db } from '#core/database/db';

import { createTestApp } from '../testing/create-test-app.ts';
import { temporaryTestDirectory } from '../testing/support/resources.ts';

const root = Bun.fileURLToPath(new URL('../../../../', import.meta.url));

const fixture = 'packages/server/test/database/fixtures/seeding.ts';

/** Seed a snapshot with the base revision's own seeders, or report that it has none. */
async function seedBase(ref: string, directory: string, path: string) {
  const sha = (
    await $`git rev-parse --verify --end-of-options ${ref + '^{commit}'}`.cwd(root).text()
  ).trim();

  await $`git archive ${sha} | tar -xf - -C ${directory}`.cwd(root);
  const modulePath = `${directory}/${fixture}`;
  const source = Bun.file(modulePath);

  if (
    !(await source.exists()) ||
    !(await source.text()).includes('export async function seedSnapshot')
  )
    return false;

  await $`bun install --frozen-lockfile`.cwd(directory);
  const base: typeof import('./fixtures/seeding.ts') = await import(
    Bun.pathToFileURL(modulePath).href
  );

  await base.seedSnapshot(path);

  return true;
}

function names(db: Db, query: SQL) {
  return db.orm.all<{ name: string }>(query).map(({ name }) => name);
}

/**
 * Every row of every table in the original snapshot must still exist after startup, with the
 * same value in each column both revisions share. Rows may be added; none may change or go.
 */
export function lostRows(db: Db, original: string) {
  db.orm.run(sql`ATTACH DATABASE ${original} AS original`);

  const tables = names(
    db,
    sql`SELECT name FROM original.sqlite_schema
      WHERE type = 'table' AND name NOT GLOB 'sqlite_*' ORDER BY name`
  );

  return tables.flatMap((table) => {
    const current = new Set(names(db, sql`SELECT name FROM pragma_table_info(${table}, 'main')`));

    if (!current.size) return [`${table}: table dropped`];

    const shared = names(db, sql`SELECT name FROM pragma_table_info(${table}, 'original')`).filter(
      (column) => current.has(column)
    );
    const columns = sql.join(
      shared.map((column) => sql.identifier(column)),
      sql`, `
    );
    const { lost } = db.orm.get<{ lost: number }>(sql`SELECT count(*) AS lost FROM (
      SELECT ${columns} FROM original.${sql.identifier(table)}
      EXCEPT SELECT ${columns} FROM main.${sql.identifier(table)})`)!;

    return lost ? [`${table}: ${lost} row(s) missing or changed`] : [];
  });
}

async function exerciseProjects(databasePath: string) {
  await using app = await createTestApp({ databasePath });

  const { items } = await app.client.projects.list({ limit: 1 });

  await app.client.projects.create({ name: 'After upgrade' });

  return items;
}

/** Run startup on a copy so SQLite can compare it against the original snapshot. */
export async function verifyUpgrade(original: string, databasePath: string) {
  await Bun.write(databasePath, Bun.file(original));
  const projects = await exerciseProjects(databasePath);
  const db = await Db.openSnapshot(databasePath);

  try {
    const lost = lostRows(db, original);

    if (lost.length) throw new Error(`Migration lost seeded data:\n${lost.join('\n')}`);

    return projects;
  } finally {
    db.close();
  }
}

async function upgrade(ref: string | undefined) {
  if (!ref) throw new TypeError('Usage: bun run database-upgrade <base-ref>');

  await using work = await temporaryTestDirectory({
    directory: root + 'target',
    prefix: 'database-upgrade-'
  });
  const original = work.path + '/original.db';
  const databasePath = work.path + '/upgraded.db';

  const base = work.path + '/base';

  await $`mkdir ${base}`;

  if (!(await seedBase(ref, base, original))) {
    console.warn(`${ref} has no registered seeders; nothing to upgrade from.`);

    return;
  }

  await verifyUpgrade(original, databasePath);
}

if (import.meta.main) await upgrade(Bun.argv[2]);
