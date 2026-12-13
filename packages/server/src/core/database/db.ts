import { CryptoHasher } from 'bun';
import { QueryPromise } from 'drizzle-orm';
import { drizzle, bunSQLiteCodecs } from 'drizzle-orm/bun-sqlite';
import type { SQLiteBunDatabase } from 'drizzle-orm/bun-sqlite';
import { migrateSync } from 'drizzle-orm/sqlite-core';
import { drizzle as asyncDrizzle } from 'drizzle-orm/sqlite-proxy';

import { ensurePrivateFile, replaceFile, temporaryDirectory } from './files.ts';
import migrations from './generated/migrations.json' with { type: 'json' };
import { databaseRelations } from './relations.ts';
import { generatedId, observeIdentityInserts, ReplicaIds } from './replica-ids.ts';
import type { SqliteConnection } from './sqlite-connection.ts';
import { LocalSqliteProxy } from './sqlite-proxy.ts';
import { openSqlite } from './sqlite-runtime.ts';
import type { Sqlite } from './sqlite-runtime.ts';

type StudyOrm = SQLiteBunDatabase<typeof databaseRelations>;

type QueryOrm = Omit<StudyOrm, 'transaction'>;

// SQLite retains DDL source text. Line endings outside quoted values and identifiers are whitespace.
function schemaSqlText(value: string): string {
  if (!value.includes('\r\n')) return value;

  const tokens =
    /'(?:[^']|'')*'|"(?:[^"]|"")*"|`(?:[^`]|``)*`|\[[^\]]*\]|--[^\n]*\n?|\/\*[\s\S]*?\*\/|\r\n/g;

  return value.replace(tokens, (token) =>
    token === '\r\n' || token.startsWith('--') || token.startsWith('/*')
      ? token.replaceAll('\r\n', '\n')
      : token
  );
}

function pageMetric(sqlite: SqliteConnection, name: 'page_size' | 'page_count'): number {
  const value = sqlite.query(`PRAGMA ${name}`).get()?.[name];

  if (typeof value !== 'bigint') throw new TypeError(`Invalid SQLite ${name}`);

  return Number(value);
}

/** Owns a SQLite connection and synchronous, nested Drizzle transactions. */

export class Db {
  private static snapshotSchema: { sql: string; identity: string } | undefined;
  readonly path: string;
  private readonly sqlite: SqliteConnection;
  private readonly database: StudyOrm;
  private readonly ids = ReplicaIds.standalone();
  private readonly codecs = {
    ...bunSQLiteCodecs,
    integer: {
      ...bunSQLiteCodecs.integer,
      normalizeParam: (value: unknown) =>
        value === generatedId ? this.ids.next(Date.now()) : value
    },
    'integer:boolean': {
      ...bunSQLiteCodecs['integer:boolean'],
      // Database returns integer columns as bigint, including boolean storage.
      normalize: (value: unknown) => value === 1n || value === 1
    },
    // Binary columns read as the driver's plain bytes, matching their declared type.
    blob: { ...bunSQLiteCodecs.blob, normalize: (value: Uint8Array) => value }
  };
  private transactionActive = false;
  private closed = false;
  private readonly root: QueryOrm;

  private constructor(sqlite: Sqlite, path: string) {
    this.sqlite = sqlite;
    this.path = path;
    this.database = drizzle({
      client: sqlite,
      relations: databaseRelations,
      codecs: this.codecs
    });
    observeIdentityInserts(this.database._.session.dialect, this.ids);
    this.root = guardTransaction(
      this.database,
      () => !this.transactionActive && !this.closed,
      'root database unavailable during transaction; use its transaction capability'
    );
  }

  /** Give async repositories exclusive use of a local connection with the same codecs. */
  static async openAsync(path: string, purpose: 'library' | 'snapshot') {
    const db = purpose === 'snapshot' ? await Db.openSnapshot(path) : await Db.open(path);

    try {
      if (purpose === 'library' && path !== ':memory:') await Db.validateSnapshot(path);

      const orm = asyncDrizzle(new LocalSqliteProxy(db.sqlite), {
        relations: databaseRelations,
        codecs: db.codecs
      });

      observeIdentityInserts(orm._.session.dialect, db.ids);

      return { orm, close: async () => db.close() };
    } catch (error) {
      db.close();

      throw error;
    }
  }

  static async open(path: string): Promise<Db> {
    if (path !== ':memory:')
      await ensurePrivateFile(
        path,
        Bun.file(new URL('../../../drizzle/initial.sqlite', import.meta.url))
      );

    const sqlite = await openSqlite(path);

    try {
      const db = new Db(sqlite, path);

      // SQLite table rebuilds must disable foreign keys before the migrator's transaction.
      sqlite.exec('PRAGMA busy_timeout = 30000; PRAGMA foreign_keys = OFF;');
      migrateSync(migrations, db.database._.session);
      sqlite.exec(
        'PRAGMA foreign_keys = ON; PRAGMA recursive_triggers = ON; PRAGMA journal_mode = WAL;'
      );

      db.observeIds();

      return db;
    } catch (error) {
      sqlite.close(true);

      throw error;
    }
  }

  /** Export only migrated Study tables from a checkpointed Turso file, excluding its change log. */
  static async exportReplica(source: string, path: string, maximumBytes: number): Promise<void> {
    const target = await Db.open(':memory:');

    try {
      const sqlite = target.sqlite;
      const pages = Math.floor(maximumBytes / pageMetric(sqlite, 'page_size'));

      if (!Number.isSafeInteger(pages) || pages < pageMetric(sqlite, 'page_count'))
        throw new RangeError('Database exceeds the backup size limit');

      sqlite.exec(`PRAGMA max_page_count = ${pages}; PRAGMA foreign_keys = OFF;`);
      sqlite.prepare('ATTACH DATABASE ? AS replica').run(source);
      target.copyReplicaTables();
      sqlite.exec('DETACH DATABASE replica;');
      await target.snapshot(path, maximumBytes);
    } finally {
      target.close();
    }
  }

  private copyReplicaTables(): void {
    // All identifiers and executable DDL come from the pristine local migrations.
    const triggers = this.sqlite
      .query("SELECT name, sql FROM main.sqlite_schema WHERE type = 'trigger' ORDER BY rowid")
      .all();
    const tables = this.sqlite
      .query(
        "SELECT name FROM main.sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%'"
      )
      .all();

    for (const { name } of triggers) this.sqlite.exec(`DROP TRIGGER main."${name}"`);

    for (const { name } of tables) {
      // A paused upload belongs to this replica's change log, never to a restored library.
      const filter = name === 'preferences' ? " WHERE scope <> 'private.sync'" : '';

      this.sqlite.exec(`DELETE FROM main."${name}";
        INSERT INTO main."${name}" SELECT * FROM replica."${name}"${filter};`);
    }

    this.sqlite.exec(`DELETE FROM main.sqlite_sequence;
      INSERT INTO main.sqlite_sequence
      SELECT name, seq FROM replica.sqlite_sequence WHERE name IN
        (SELECT name FROM main.sqlite_schema WHERE type = 'table');`);

    for (const trigger of triggers) {
      if (typeof trigger.sql !== 'string') throw new TypeError('Invalid trigger definition');

      this.sqlite.exec(trigger.sql);
    }
  }

  /** Flush an exclusively owned file before replacement, without updating its schema. */
  static async checkpointFile(path: string): Promise<void> {
    const sqlite: SqliteConnection = await openSqlite(path);

    try {
      const result = sqlite.query('PRAGMA wal_checkpoint(TRUNCATE)').get();

      if (result?.busy !== 0n) throw new Error('Database checkpoint is busy');
    } finally {
      sqlite.close(true);
    }
  }

  /** SQLite's online backup includes committed WAL pages in one consistent snapshot. */
  snapshot(path: string, maximumBytes?: number): Promise<number> {
    this.assertActive();

    const pageSize = pageMetric(this.sqlite, 'page_size');

    const checkSize = (pages: number) => {
      if (maximumBytes !== undefined && pages * pageSize > maximumBytes)
        throw new RangeError('Snapshot exceeds size bound');
    };

    checkSize(pageMetric(this.sqlite, 'page_count'));

    // Reserve writers while checking size and serializing so the allocation cannot outgrow its bound.
    this.sqlite.exec('BEGIN IMMEDIATE');
    let bytes: Uint8Array;

    try {
      checkSize(pageMetric(this.sqlite, 'page_count'));
      bytes = this.sqlite.serialize();
      checkSize(Math.ceil(bytes.byteLength / pageSize));
      this.sqlite.exec('COMMIT');
    } catch (error) {
      this.sqlite.exec('ROLLBACK');

      throw error;
    }

    return replaceFile(path, bytes).then(() => bytes.byteLength / pageSize);
  }

  /** Stable logical fingerprint, independent of WAL/checkpoint and backup header counters. */
  contentIdentity(): string {
    return this.transaction((tx) => tx.contentIdentity());
  }

  private readContentIdentity(): string {
    const hash = new CryptoHasher('sha256').update(this.schemaIdentity());

    const tables = this.sqlite
      .query(
        "SELECT name FROM sqlite_schema WHERE type='table' AND (name NOT LIKE 'sqlite_%' OR name='sqlite_sequence') ORDER BY name"
      )
      .all();

    for (const table of tables) {
      const name = table.name;

      if (typeof name !== 'string') throw new TypeError('Invalid SQLite table name');

      hash.update(name);
      // Identifiers originate in the already-supported schema, never an operation input.

      for (const row of this.sqlite
        .prepare('SELECT * FROM "' + name.replaceAll('"', '""') + '"')
        .iterate())
        hash.update(
          JSON.stringify(row, (_, value) =>
            typeof value === 'bigint'
              ? { integer: value.toString() }
              : value instanceof Uint8Array
                ? { blob: value.toBase64() }
                : value
          )
        );
    }

    return hash.digest('hex');
  }

  /** Exact migrator-owned schema identity, including Drizzle receipts and trigger SQL. */
  schemaIdentity(): string {
    const schema = this.schemaSqlIdentity();

    const migrations = this.sqlite
      .prepare('SELECT id,name,hash,created_at FROM __drizzle_migrations ORDER BY id')
      .all();

    return new CryptoHasher('sha256')
      .update(
        JSON.stringify({ schema, migrations }, (_, value) =>
          typeof value === 'bigint' ? value.toString() : value
        )
      )
      .digest('hex');
  }

  private schemaSqlIdentity(): string {
    return JSON.stringify(
      this.sqlite
        .prepare('SELECT type,name,tbl_name,sql FROM sqlite_schema ORDER BY type,name')
        .all(),
      (key, value: unknown) =>
        key === 'sql' && typeof value === 'string' ? schemaSqlText(value) : value
    );
  }

  /** Migrations are fixed for this process; retain only trusted fingerprints, never a connection. */
  private static async supportedSnapshotSchema() {
    if (Db.snapshotSchema) return Db.snapshotSchema;

    await using folder = await temporaryDirectory('study-schema-');
    const reference = await Db.open(folder.path + '/reference.sqlite');

    try {
      Db.snapshotSchema = {
        sql: reference.schemaSqlIdentity(),
        identity: reference.schemaIdentity()
      };

      return Db.snapshotSchema;
    } finally {
      reference.close();
    }
  }

  /** Schema fingerprint used when listing managed backup manifests. */
  static async supportedSnapshotIdentity(): Promise<string> {
    return (await Db.supportedSnapshotSchema()).identity;
  }

  /** Validate untrusted schema before running integrity checks or opening it for writes. */
  static async validateSnapshot(path: string): Promise<string> {
    const sqlite = await openSqlite(path, 'readonly');

    const candidate = new Db(sqlite, path);

    try {
      const reference = await Db.supportedSnapshotSchema();

      sqlite.exec('PRAGMA trusted_schema = OFF;');

      if (candidate.schemaSqlIdentity() !== reference.sql)
        throw new TypeError('Unsupported snapshot schema');

      const expected = reference.identity;

      if (candidate.schemaIdentity() !== expected)
        throw new TypeError('Unsupported snapshot schema');

      sqlite.exec('PRAGMA trusted_schema = ON; PRAGMA foreign_keys = ON;');

      const integrity = candidate.sqlite.query('PRAGMA integrity_check').all();

      if (
        integrity.length !== 1 ||
        integrity[0]?.integrity_check !== 'ok' ||
        sqlite.prepare('PRAGMA foreign_key_check').all().length
      )
        throw new TypeError('Invalid snapshot integrity');

      return expected;
    } finally {
      sqlite.close(true);
    }
  }

  /** Open only after a caller has compared the untrusted file's schema to the supported schema. */
  static async openSnapshot(path: string): Promise<Db> {
    await Db.validateSnapshot(path);

    const sqlite = await openSqlite(path);

    try {
      sqlite.exec('PRAGMA foreign_keys = ON; PRAGMA recursive_triggers = ON;');

      const db = new Db(sqlite, path);

      db.observeIds();

      return db;
    } catch (error) {
      sqlite.close(true);

      throw error;
    }
  }

  private observeIds(): void {
    const high = this.sqlite.query('SELECT max(seq) AS high FROM sqlite_sequence').get()?.high;

    if (typeof high === 'bigint') this.ids.observe(high);
  }

  get orm(): QueryOrm {
    this.assertActive();

    return this.root;
  }

  transaction<T>(work: (tx: DbTransaction) => T): T {
    this.assertActive();

    if (isAsyncFunction(work)) throw new TypeError('transaction callback must be synchronous');

    this.transactionActive = true;

    try {
      let result!: T;

      this.database.transaction(
        (tx) => {
          result = runTransaction(tx, this.sqlite, () => this.readContentIdentity(), work);
        },
        { behavior: 'immediate' }
      );

      return result;
    } finally {
      this.transactionActive = false;
    }
  }

  /** Executes connection-local SQL outside a transaction. */
  exec(statement: string): void {
    this.assertActive();
    this.sqlite.exec(statement);
  }

  close(): void {
    this.assertActive();
    // Strict close prevents outstanding statements from silently retaining connection locks.
    this.sqlite.close(true);
    this.closed = true;
  }

  private assertActive(): void {
    if (this.closed) throw new Error('Database has closed');

    if (this.transactionActive)
      throw new Error(
        'root database unavailable during transaction; use its transaction capability'
      );
  }
}

/** A transaction-scoped database capability, invalid after its callback returns. */
export interface DbTransaction {
  readonly orm: QueryOrm;
  exec(statement: string): void;
  contentIdentity(): string;
  transaction<T>(work: (tx: DbTransaction) => T): T;
}

// Plain rows outlive their query; method-bearing objects retain execution authority.
function isQueryResult(value: object): boolean {
  if (Array.isArray(value) || ArrayBuffer.isView(value)) return true;

  const prototype = Object.getPrototypeOf(value);

  if (prototype !== Object.prototype && prototype !== null) return false;

  return Object.values(value).every((member) => typeof member !== 'function');
}

export function guardTransaction<T extends object>(
  value: T,
  active: () => boolean,
  message = 'transaction scope has ended',
  track?: (operation: Promise<unknown>) => void
): T {
  const wrapped = new WeakMap<object, object>();
  const guard = (item: unknown, queryNamespace = false): unknown => {
    if ((typeof item !== 'object' || item === null) && typeof item !== 'function') return item;

    if (item instanceof Promise) {
      track?.(item);

      return item;
    }

    if (!queryNamespace && isQueryResult(item)) return item;

    const object = item as object;
    const existing = wrapped.get(object);

    if (existing) return existing;

    const proxy = new Proxy(object, {
      get(target, key) {
        if (!active()) throw new Error(message);

        if (key === 'transaction') throw new TypeError('Use the database transaction capability');

        const member = Reflect.get(target, key, target);

        if (typeof member === 'function')
          return (...args: unknown[]) => {
            if (!active()) throw new Error(message);

            if (key === 'then' && track && member === QueryPromise.prototype.then) {
              // Track the statement before attaching the await resolver or other continuation.
              const statement = (target as QueryPromise<unknown>).execute();

              track(statement);

              return Reflect.apply(statement.then, statement, args);
            }

            return guard(Reflect.apply(member, target, args));
          };

        // The relational query namespace is a plain object containing live builders.
        return guard(member, key === 'query');
      }
    });

    wrapped.set(object, proxy);

    return proxy;
  };

  return guard(value) as T;
}

function isAsyncFunction(work: Function): boolean {
  return Object.prototype.toString.call(work) === '[object AsyncFunction]';
}

function runTransaction<T>(
  orm: StudyOrm,
  sqlite: SqliteConnection,
  identity: () => string,
  work: (tx: DbTransaction) => T
): T {
  if (isAsyncFunction(work)) throw new TypeError('transaction callback must be synchronous');

  let active = true;
  const guarded = guardTransaction(orm, () => active);
  const view: DbTransaction = {
    get orm() {
      if (!active) throw new Error('transaction scope has ended');

      return guarded;
    },
    exec: (statement) => {
      if (!active) throw new Error('transaction scope has ended');

      sqlite.exec(statement);
    },
    contentIdentity: () => {
      if (!active) throw new Error('transaction scope has ended');

      return identity();
    },
    transaction: <A>(nested: (tx: DbTransaction) => A): A => {
      if (!active) throw new Error('transaction scope has ended');

      if (isAsyncFunction(nested)) throw new TypeError('transaction callback must be synchronous');

      let result!: A;

      orm.transaction((tx) => {
        result = runTransaction(tx, sqlite, identity, nested);
      });

      return result;
    }
  };

  try {
    const value = work(view);

    if (
      value !== null &&
      (typeof value === 'object' || typeof value === 'function') &&
      typeof (value as { then?: unknown }).then === 'function'
    ) {
      if (value instanceof Promise) value.catch(() => {});

      throw new TypeError('transaction callback must be synchronous');
    }

    return value;
  } finally {
    active = false;
  }
}
