import { and, eq, getTableColumns, getTableName, is, sql } from 'drizzle-orm';
import type { InferSelectModel } from 'drizzle-orm';
import {
  getTableConfig,
  SQLiteAsyncDatabase,
  SQLiteColumn,
  SQLiteTable
} from 'drizzle-orm/sqlite-core';
import { seed as generate } from 'drizzle-seed';
import type { FunctionsVersioning } from 'drizzle-seed';

import { registeredSeeders } from '#core/database';
import type { Reference, References, Rows, Seeder, Values } from '#core/database';
import { Db } from '#core/database/bun';

import * as schema from '../../../src/core/database/schema.ts';

type Row<T extends SQLiteTable> = InferSelectModel<T>;

type SeedArguments<T extends SQLiteTable, R extends References> =
  {} extends Rows<R>
    ? [references?: Rows<R>, values?: Values<T, R>]
    : [references: Rows<R>, values?: Values<T, R>];

let generation = 0;

/** Every table of the schema with the seeder registered for it, if any. */
export function tableSeeders(): Map<SQLiteTable, Seeder | undefined> {
  const tables = new Map<SQLiteTable, Seeder | undefined>(
    Object.values(schema)
      .filter((value) => is(value, SQLiteTable))
      .map((table) => [table, undefined])
  );

  for (const seeder of registeredSeeders()) tables.set(seeder.table, seeder);

  return tables;
}

const seeders = tableSeeders();

const migrated = new Set(
  [...seeders].flatMap(([table, seeder]) => (seeder?.migrated ? [table] : []))
);

/** The application database opens SQLite through the asynchronous driver. */
function asyncOrm(db: Db) {
  const orm = db.orm;

  if (!is(orm, SQLiteAsyncDatabase)) throw new TypeError('Expected the SQLite database');

  return orm;
}

function columnsByName(table: SQLiteTable) {
  return new Map(Object.entries(getTableColumns(table)).map(([key, column]) => [column.name, key]));
}

function primaryKey(table: SQLiteTable): SQLiteColumn[] {
  const config = getTableConfig(table);

  return config.primaryKeys[0]?.columns ?? config.columns.filter((column) => column.primary);
}

function tableName(table: SQLiteTable) {
  return getTableConfig(table).name;
}

function referencedValues(seeder: Seeder, rows: object) {
  const values = new Map<string, unknown>();

  for (const [name, reference] of Object.entries(seeder.references())) {
    const row: Record<string, unknown> | undefined = Reflect.get(rows, name);

    if (row) copyReference(seeder, name, reference, row, values);
    else if (!reference.optional || seeder.chosen.has(name))
      throw new TypeError(`${tableName(seeder.table)} requires ${name}`);
  }

  return values;
}

function copyReference(
  seeder: Seeder,
  name: string,
  reference: Reference,
  row: Record<string, unknown>,
  values: Map<string, unknown>
) {
  for (const [column, expected] of Object.entries(reference.values))
    if (!Bun.deepEquals(row[column], expected))
      throw new TypeError(`${tableName(seeder.table)} requires ${name}.${column} = ${expected}`);

  for (const [column, property] of Object.entries(reference.columns)) {
    const value = row[property];

    // Shared columns of overlapping composite keys must name the same parent.
    if (values.has(column) && values.get(column) !== value)
      throw new TypeError(`${tableName(seeder.table)}.${column} disagrees between references`);

    values.set(column, value);
  }
}

/**
 * Declared foreign keys that no reference fills would be left to guessed identifiers. A key
 * whose columns are all required needs a required reference; others need any reference.
 */
export function uncoveredForeignKeys(seeder: Seeder): string[] {
  const keys = columnsByName(seeder.table);
  const filled = new Map<string, boolean>();

  for (const reference of Object.values(seeder.references()))
    for (const column of Object.keys(reference.columns))
      filled.set(column, filled.get(column) === false ? false : reference.optional);

  return getTableConfig(seeder.table).foreignKeys.flatMap((foreignKey) => {
    const { columns, foreignTable } = foreignKey.reference();

    if (migrated.has(foreignTable)) return [];

    const names = columns.map((column) => keys.get(column.name)!);
    const required = columns.every((column) => column.notNull);
    const covered = required
      ? names.every((name) => filled.get(name) === false)
      : names.every((name) => filled.has(name));

    return covered
      ? []
      : [
          `${tableName(seeder.table)} needs a ${required ? 'required' : 'optional'} reference to ${tableName(foreignTable)} for ${names.join(', ')}`
        ];
  });
}

function plain(value: unknown) {
  return typeof value === 'bigint' ? Number(value) : value;
}

/** Pinned values fill their column; nullable and defaulted columns keep the database default. */
function refinement(f: FunctionsVersioning, table: SQLiteTable, values: Map<string, unknown>) {
  const key = new Set(primaryKey(table));

  return Object.fromEntries(
    Object.entries(getTableColumns(table)).flatMap(([name, column]) => {
      if (values.has(name)) {
        const value = values.get(name);

        // Key columns need a generator that can produce unique values.
        return [
          [
            name,
            key.has(column) || column.isUnique
              ? f.valuesFromArray({ values: [plain(value) as string | number] })
              : f.default({ defaultValue: value })
          ]
        ];
      }

      if (!column.notNull || column.hasDefault)
        return [[name, f.default({ defaultValue: undefined })]];

      // Vocabulary columns default to their first code; seeders pin the others.
      if (column.enumValues?.length)
        return [[name, f.valuesFromArray({ values: [column.enumValues[0]!] })]];

      // Counts, timestamps and revisions must be positive.
      if (column.getSQLType() === 'integer') return [[name, f.valuesFromArray({ values: [1] })]];

      return [];
    })
  );
}

/** The row matching the condition, or the row the last insert stored. */
async function read<T extends SQLiteTable>(
  db: Db,
  table: T,
  where: ReturnType<typeof and> = sql`rowid = last_insert_rowid()`
): Promise<Row<T>> {
  const [row] = await asyncOrm(db)
    .select()
    .from(table as SQLiteTable)
    .where(where)
    .limit(1);

  if (!row) throw new TypeError(`${tableName(table)} row was not stored`);

  return row as Row<T>;
}

/** Whether the named columns cover a key of the table, so they identify one row. */
function exclusive(table: SQLiteTable, columns: object) {
  const names = new Set(
    Object.keys(columns).flatMap((key) => getTableColumns(table)[key]?.name ?? [])
  );

  return uniqueKeys(table).some((key) => key.every((column) => names.has(column.name)));
}

/** Column sets that identify a row: the primary key and every unique index. */
function uniqueKeys(table: SQLiteTable): SQLiteColumn[][] {
  const config = getTableConfig(table);

  return [
    primaryKey(table),
    ...config.columns.filter((column) => column.isUnique).map((column) => [column]),
    ...config.indexes.flatMap(({ config: index }) =>
      index.unique && index.columns.every((column) => is(column, SQLiteColumn))
        ? [index.columns as SQLiteColumn[]]
        : []
    )
  ].filter((columns) => columns.length);
}

/**
 * A key with one unpinned integer column continues after the rows that earlier seeds and
 * migrations stored under the same values of its other columns, so identities and positions
 * never collide.
 */
async function nextKeys(db: Db, table: SQLiteTable, values: Map<string, unknown>) {
  const names = columnsByName(table);

  for (const columns of uniqueKeys(table)) {
    const open = columns.filter((column) => !values.has(names.get(column.name)!));
    const [next] = open;

    if (open.length !== 1 || next!.getSQLType() !== 'integer') continue;

    const scope = columns
      .filter((column) => column !== next)
      .map((column) => eq(column, values.get(names.get(column.name)!)));
    const [last] = await asyncOrm(db)
      .select({ value: sql<bigint | null>`max(${next})` })
      .from(table)
      .where(and(...scope));

    values.set(names.get(next!.name)!, (last?.value ?? 0n) + 1n);
  }
}

/** Insert one generated row built from the referenced rows and return it as stored. */
async function seed<T extends SQLiteTable, R extends References>(
  db: Db,
  seeder: Seeder<T, R>,
  ...[rows = {} as Rows<R>, overrides = {}]: SeedArguments<T, R>
): Promise<Row<T>> {
  const { table } = seeder;

  if (seeder.migrated) throw new TypeError(`${tableName(table)} rows come from migrations`);

  const values = new Map<string, unknown>(Object.entries({ ...seeder.values(rows), ...overrides }));

  for (const [name, value] of referencedValues(seeder, rows)) values.set(name, value);

  if (seeder.derived) {
    const columns = getTableColumns(table);

    return await read(
      db,
      table,
      and(...[...values].map(([name, value]) => eq(columns[name]!, value)))
    );
  }

  await nextKeys(db, table, values);

  generation += 1;
  // The refinement is built per column at runtime, so the schema is widened here.
  const tables: Record<'row', SQLiteTable> = { row: table };

  await generate(asyncOrm(db), tables, { count: 1, seed: generation, relations: {} }).refine(
    (f) => ({ row: { columns: refinement(f, table, values) } })
  );

  return await read(db, table);
}

/**
 * Rows seeded so far, newest last, and the state each has reached. A row seeded to bring
 * another into a state shares that state, so only references that ask for the state reuse it.
 */
class Pool {
  readonly #rows = new Map<SQLiteTable, object[]>();
  readonly #states = new WeakMap<object, string>();
  readonly #claimed = new WeakSet<object>();
  readonly #log: object[] = [];

  /**
   * The newest row holding the values, in the state, or initial when none is named. Values that
   * identify a row find it whatever its state or claim.
   */
  find(table: SQLiteTable, values: object, state?: string) {
    const identified = exclusive(table, values);

    return this.#rows
      .get(table)
      ?.findLast(
        (row) =>
          matches(row, values) &&
          (identified || (this.#states.get(row) === state && !this.#claimed.has(row)))
      );
  }

  /** The lifecycle state a row has taken, if any. */
  state(row: object) {
    return this.#states.get(row);
  }

  /** Keep a row for the reference that claimed it. */
  claim(row: object) {
    this.#claimed.add(row);
  }

  /** The newest row holding the values, whatever its state. */
  any(table: SQLiteTable, values: object) {
    return this.#rows.get(table)?.findLast((row) => matches(row, values));
  }

  /** Store a row as the newest of its table, so later references resolve to it. */
  add(table: SQLiteTable, row: object, state?: string, replaces?: object) {
    const rows = (this.#rows.get(table) ?? []).filter((existing) => existing !== replaces);

    rows.push(row);
    this.#rows.set(table, rows);
    this.#log.push(row);

    if (state) this.#states.set(row, state);

    if (replaces && this.#claimed.has(replaces)) this.#claimed.add(row);
  }

  /** A mark from which {@link Pool.enter} moves the rows seeded since into a state. */
  mark() {
    return this.#log.length;
  }

  enter(mark: number, state: string) {
    for (const row of this.#log.slice(mark)) this.#states.set(row, state);
  }
}

/**
 * Resolve one reference of a row being seeded. Columns the row already fixed pin the parent;
 * the seeder's alignment and the reference's values complete it.
 */
async function seedReference(
  db: Db,
  seeder: Seeder,
  name: string,
  reference: Reference,
  {
    rows,
    fixed,
    pool,
    path
  }: { rows: Record<string, object>; fixed: Map<string, unknown>; pool: Pool; path: SQLiteTable[] }
): Promise<object> {
  const parent = seeders.get(reference.table)!;

  if (parent.migrated) throw new TypeError(`${getTableName(seeder.table)} references codes`);

  const pinned = Object.fromEntries(
    Object.entries(reference.columns).flatMap(([column, parentColumn]) =>
      fixed.has(column) ? [[parentColumn, fixed.get(column)]] : []
    )
  );
  const claims = reference.claims || exclusive(seeder.table, reference.columns);
  const aligned = Reflect.get(seeder.align(rows as never), name) as object | undefined;
  const row = await seedTree(
    db,
    parent,
    { ...pinned, ...aligned, ...reference.values },
    pool,
    reference.state,
    path,
    claims && !exclusive(reference.table, pinned)
  );

  if (claims) pool.claim(row);

  return row;
}

/**
 * Insert a row of the seeder's table. Each required reference resolves to the newest matching
 * row, which is seeded first when there is none. References that share a column of a composite
 * key resolve to rows that agree on it.
 */
async function seedRow(
  db: Db,
  seeder: Seeder,
  values: object,
  pool: Pool,
  path: SQLiteTable[]
): Promise<object> {
  if (path.includes(seeder.table))
    throw new TypeError(
      `Required references form a cycle: ${[...path, seeder.table].map(getTableName).join(' -> ')}`
    );

  const rows: Record<string, object> = {};
  const fixed = new Map<string, unknown>(Object.entries(values));

  for (const [name, reference] of Object.entries(seeder.references())) {
    const named = Object.keys(reference.columns).some((column) => column in values);

    if (reference.optional && !seeder.chosen.has(name) && !named) continue;

    const row = await seedReference(db, seeder, name, reference, {
      rows,
      fixed,
      pool,
      path: [...path, seeder.table]
    });

    rows[name] = row;

    for (const [column, parentColumn] of Object.entries(reference.columns))
      fixed.set(column, Reflect.get(row, parentColumn));
  }

  const row = await seed(db, seeder, rows, values);

  pool.add(seeder.table, row);

  return row;
}

/**
 * Seed the rows that complete the state for the row, then write the state's values to it. Rows
 * that complete the state through a row seeded here follow it, in dependency order.
 */
async function advance(db: Db, seeder: Seeder, row: object, pool: Pool, name: string) {
  const state = seeder.states[name];

  if (!state)
    throw new TypeError(`${getTableName(seeder.table)} declares no ${name} state for references`);

  const mark = pool.mark();
  // Rows the owner references complete it too, like the blocks of its snapshot.
  const owners = new Map<SQLiteTable, object[]>(
    Object.values(seeder.references()).flatMap((reference) => {
      const parent = pool.any(
        reference.table,
        Object.fromEntries(
          Object.entries(reference.columns).map(([column, key]) => [key, Reflect.get(row, column)])
        )
      );

      return parent ? [[reference.table, [parent]] as const] : [];
    })
  );

  owners.set(seeder.table, [row]);
  const pending = registeredSeeders().flatMap((child) =>
    child.completes
      .filter((completion) => completion.state === name)
      .map((completion) => ({ child, completion }))
  );

  for (let next = ready(pending, owners); next; next = ready(pending, owners)) {
    const { child, completion, reference, parents } = next;
    const seeded = owners.get(child.table) ?? [];

    for (const parent of parents.filter((candidate) => matches(candidate, reference.values))) {
      const pinned = Object.fromEntries(
        Object.entries(reference.columns).map(([column, key]) => [
          column,
          Reflect.get(parent, key as string)
        ])
      );

      for (const values of completion.rows ?? [{}])
        seeded.push(await seedRow(db, child, { ...values, ...pinned }, pool, []));
    }

    owners.set(child.table, seeded);
  }

  pool.enter(mark, name);

  const keys = columnsByName(seeder.table);
  const where = and(
    ...primaryKey(seeder.table).map((column) =>
      eq(column, Reflect.get(row, keys.get(column.name)!))
    )
  );

  await asyncOrm(db).update(seeder.table).set(state.set).where(where);
  const advanced = await read(db, seeder.table, where);

  pool.add(seeder.table, advanced, name, row);

  return advanced;
}

type Pending = { child: Seeder; completion: Seeder['completes'][number] }[];

/** Take the first completion whose referenced rows have been seeded for the state. */
function ready(pending: Pending, owners: Map<SQLiteTable, object[]>) {
  for (const [index, { child, completion }] of pending.entries()) {
    const reference = child.references()[completion.reference]!;
    const parents = owners.get(reference.table);

    if (parents) {
      pending.splice(index, 1);

      return { child, completion, reference, parents };
    }
  }

  return undefined;
}

/** Whether the row holds the values; byte columns compare by content. */
function matches(row: object, values: object) {
  return Object.entries(values).every(([key, value]) =>
    Bun.deepEquals(Reflect.get(row, key), value)
  );
}

/**
 * The newest row of the seeder's table that holds the values and has reached the state, seeding
 * one when there is none. A row is seeded afresh before it advances to a state, so rows that
 * other references hold in their initial state keep it.
 */
async function seedTree(
  db: Db,
  seeder: Seeder,
  values: object = {},
  pool = new Pool(),
  state?: string,
  path: SQLiteTable[] = [],
  fresh = false
): Promise<object> {
  const existing = fresh ? undefined : pool.find(seeder.table, values, state);

  if (existing)
    return state && pool.state(existing) !== state
      ? await advance(db, seeder, existing, pool, state)
      : existing;

  const row = await seedRow(db, seeder, values, pool, path);

  return state ? await advance(db, seeder, row, pool, state) : row;
}

async function stored(db: Db, table: SQLiteTable) {
  const [row] = await asyncOrm(db)
    .select({ one: sql`1` })
    .from(table)
    .limit(1);

  return row !== undefined;
}

/**
 * Seed every registered table that has no rows yet, sharing referenced rows between tables.
 * Returns each table that is still empty with the reason its seeder failed. Seeders run in
 * `order`, which defaults to the order their modules were imported in.
 */
export async function seedDatabase(
  db: Db,
  order: readonly Seeder[] = registeredSeeders()
): Promise<Map<string, string>> {
  const pool = new Pool();
  const failures = new Map<string, string>();

  for (const seeder of order) {
    if (seeder.migrated || (await stored(db, seeder.table))) continue;

    try {
      await seedTree(db, seeder, {}, pool);
    } catch (error) {
      const cause = (error as Error).cause as Error | undefined;

      failures.set(getTableName(seeder.table), cause?.message ?? (error as Error).message);
    }
  }

  for (const table of seeders.keys())
    if (!(await stored(db, table)) && !failures.has(getTableName(table)))
      failures.set(getTableName(table), 'no row was stored');

  return failures;
}

/** Write a migrated snapshot with a row in every table to `path`, seeded by the registered seeders. */
export async function seedSnapshot(path: string) {
  const db = await Db.open(':memory:');

  try {
    const failures = await seedDatabase(db);

    if (failures.size)
      throw new Error(
        `Seeding left tables empty:\n${[...failures].map(([table, reason]) => `${table}: ${reason}`).join('\n')}`
      );

    // A seeded sync binding would open the snapshot on Turso.
    db.exec('DELETE FROM sync_binding');

    await db.snapshot(path);
  } finally {
    db.close();
  }

  await Db.validateSnapshot(path);
}
