import { CryptoHasher } from 'bun';
import { drizzle, bunSQLiteCodecs } from 'drizzle-orm/bun-sqlite';
import type { SQLiteBunDatabase } from 'drizzle-orm/bun-sqlite';
import { migrateAsync, migrateSync } from 'drizzle-orm/sqlite-core';
import { drizzle as asyncDrizzle } from 'drizzle-orm/sqlite-proxy';

import { preparePrivateFile, replaceFile, temporaryDirectory } from './files.ts';
import migrations from './generated/migrations.json' with { type: 'json' };
import {
  adoptLocalWork,
  engineDevice,
  replayLibrary,
  setAsidePath,
  setAsidePlainLibrary
} from './library-takeover.ts';
import { databaseRelations } from './relations.ts';
import { generatedId, observeIdentityInserts, ReplicaIds } from './replica-ids.ts';
import { localDevice } from './schema/workflow-engine/shared.ts';
import { LocalSqliteProxy, openSqlite } from './sqlite-runtime.ts';
import type { Sqlite, SqliteBinding, SqliteRow } from './sqlite-runtime.ts';
import { openTurso, TursoSqliteProxy } from './turso-runtime.ts';

type StudyOrm = SQLiteBunDatabase<typeof databaseRelations>;

type QueryOrm = Omit<StudyOrm, 'transaction'>;

const initialLibrary = Bun.file(new URL('../../../drizzle/initial.sqlite', import.meta.url));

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

type ReadRows = (sql: string, params: SqliteBinding[]) => Promise<SqliteRow[]>;

/** Turso stores its own SQL text and bookkeeping tables, not the migrations' original DDL. */
const tursoBookkeeping = String.raw`name NOT LIKE 'turso\_cdc%' ESCAPE '\'
  AND name NOT LIKE '\_\_turso\_internal\_%' ESCAPE '\'
  AND name NOT LIKE 'sqlite\_autoindex\_turso\_cdc%' ESCAPE '\'`;

/**
 * The schema as both engines report it: every object, each table's columns and the applied
 * migrations. Turso re-renders stored DDL, so this is what a synced library can be checked by.
 */
async function schemaStructure(read: ReadRows): Promise<string> {
  const objects = await read(
    `SELECT type,name,tbl_name FROM sqlite_schema WHERE ${tursoBookkeeping} ORDER BY type,name`,
    []
  );
  const columns = [];

  for (const object of objects)
    if (object.type === 'table')
      columns.push(
        await read(
          'SELECT name,upper(type) AS type,"notnull",pk FROM pragma_table_info(?) ORDER BY cid',
          [object.name as SqliteBinding]
        )
      );

  const migrated = await read(
    'SELECT id,name,hash,created_at FROM __drizzle_migrations ORDER BY id',
    []
  );

  return JSON.stringify({ objects, columns, migrated }, (_, value: unknown) =>
    typeof value === 'bigint' || typeof value === 'number' ? String(value) : value
  );
}

/** One codec set for both engines; `ids` fills generated identities in inserts. */
function libraryCodecs(ids: ReplicaIds) {
  return {
    ...bunSQLiteCodecs,
    integer: {
      ...bunSQLiteCodecs.integer,
      normalizeParam: (value: unknown) => (value === generatedId ? ids.next(Date.now()) : value)
    },
    'integer:boolean': {
      ...bunSQLiteCodecs['integer:boolean'],
      // Database returns integer columns as bigint, including boolean storage.
      normalize: (value: unknown) => value === 1n || value === 1
    },
    // Binary columns read as the driver's plain bytes, matching their declared type.
    blob: { ...bunSQLiteCodecs.blob, normalize: (value: Uint8Array) => value }
  };
}

function pageMetric(sqlite: Sqlite, name: 'page_size' | 'page_count'): number {
  const value = sqlite.query<SqliteRow, []>(`PRAGMA ${name}`).get()?.[name];

  if (typeof value !== 'bigint') throw new TypeError(`Invalid SQLite ${name}`);

  return Number(value);
}

/** Owns a SQLite connection and synchronous, nested Drizzle transactions. */
export class Db {
  private static snapshotSchema: { sql: string; identity: string; structure: string } | undefined;
  readonly path: string;
  private readonly sqlite: Sqlite;
  private readonly database: StudyOrm;
  private readonly ids = ReplicaIds.standalone();
  private readonly codecs = libraryCodecs(this.ids);
  private closed = false;

  private constructor(sqlite: Sqlite, path: string) {
    this.sqlite = sqlite;
    this.path = path;
    this.database = drizzle({
      client: sqlite,
      relations: databaseRelations,
      codecs: this.codecs
    });
    observeIdentityInserts(this.database._.session.dialect, this.ids);
  }

  /** The library connection, migrated and validated, behind the async Drizzle interface. */
  static async openLibrary(path: string) {
    return Db.serveAsync(await Db.open(path), async () => {
      if (path !== ':memory:') await Db.validateSnapshot(path);
    });
  }

  /** A validated snapshot behind the async Drizzle interface, for inspecting a backup. */
  static async openSnapshotAsync(path: string) {
    return Db.serveAsync(await Db.openSnapshot(path));
  }

  /**
   * True when the library holds a sync binding, or Turso has already opened it (its `-info`
   * file exists). Reads without writing; Bun never opens a file Turso has taken over.
   */
  static async isSynced(path: string): Promise<boolean> {
    if (path === ':memory:') return false;

    if (await Bun.file(path + '-info').exists()) return true;

    // A takeover a crash interrupted resumes from the file it set aside.
    if (await Bun.file(setAsidePath(path)).exists()) return true;

    if (!(await Bun.file(path).exists())) return false;

    const sqlite = await openSqlite(path, 'readonly');

    try {
      // A library from before sync bindings has no table to read; SQLite rejects naming it.
      const bindable = sqlite
        .query<SqliteRow, []>(
          "SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'sync_binding'"
        )
        .get();

      return bindable !== null && sqlite.query('SELECT 1 FROM sync_binding').get() !== null;
    } finally {
      sqlite.close();
    }
  }

  /**
   * The library on the Turso sync engine, migrated and validated. It touches the network only
   * when its replica exchanges with a remote.
   */
  static async openSynced(path: string) {
    const plain = await setAsidePlainLibrary(path);

    await preparePrivateFile(path);

    const { client, replica } = await openTurso(path);

    try {
      const ids = ReplicaIds.standalone();
      const proxy = new TursoSqliteProxy(client);
      const orm = asyncDrizzle(proxy, { relations: databaseRelations, codecs: libraryCodecs(ids) });

      observeIdentityInserts(orm._.session.dialect, ids);
      // Table rebuilds need foreign keys off outside the migrator's transaction, as on Bun.
      await proxy.run('PRAGMA foreign_keys = OFF', []);

      if (plain) await replayLibrary(plain, proxy);

      await migrateAsync(migrations, orm);
      await proxy.run('PRAGMA foreign_keys = ON', []);

      const device = await engineDevice(path);

      await adoptLocalWork(orm, device);

      const structure = await schemaStructure((sql, params) => proxy.all(sql, params, 'object'));

      if (structure !== (await Db.supportedSnapshotSchema()).structure)
        throw new TypeError('Unsupported snapshot schema');

      const integrity = await proxy.all('PRAGMA integrity_check', [], 'object');

      // Turso reports no foreign key violations, so integrity is the remaining check.
      if (integrity.length !== 1 || integrity[0]?.integrity_check !== 'ok')
        throw new TypeError('Invalid snapshot integrity');

      const high = (await proxy.get('SELECT max(seq) AS high FROM sqlite_sequence', [], 'object'))
        ?.high;

      if (typeof high === 'bigint') ids.observe(high);

      if (plain) await Bun.file(plain).delete();

      return { orm, device, replica, close: () => client.close() };
    } catch (error) {
      await client.close();

      throw error;
    }
  }

  /** Give async repositories exclusive use of the connection with the same codecs. */
  private static async serveAsync(db: Db, check = async () => {}) {
    try {
      await check();

      const orm = asyncDrizzle(new LocalSqliteProxy(db.sqlite), {
        relations: databaseRelations,
        codecs: db.codecs
      });

      observeIdentityInserts(orm._.session.dialect, db.ids);

      return { orm, device: localDevice, close: async () => db.close() };
    } catch (error) {
      db.close();

      throw error;
    }
  }

  static async open(path: string): Promise<Db> {
    if (path !== ':memory:') await preparePrivateFile(path, initialLibrary);

    return Db.connect(path, (db) => {
      // SQLite table rebuilds must disable foreign keys before the migrator's transaction.
      db.sqlite.exec('PRAGMA busy_timeout = 30000; PRAGMA foreign_keys = OFF;');
      migrateSync(migrations, db.database._.session);
      // oxlint-disable-next-line study/turso-compatible-sql -- The local file also fires delete guards under REPLACE.
      db.sqlite.exec(
        'PRAGMA foreign_keys = ON; PRAGMA recursive_triggers = ON; PRAGMA journal_mode = WAL;'
      );
    });
  }

  /** Opens a connection, lets `setup` prepare it and resumes generated IDs past stored rows. */
  private static async connect(path: string, setup: (db: Db) => void): Promise<Db> {
    const sqlite = await openSqlite(path);

    try {
      const db = new Db(sqlite, path);

      setup(db);
      db.observeIds();

      return db;
    } catch (error) {
      sqlite.close(true);

      throw error;
    }
  }

  /** Flush an exclusively owned file before replacement, without updating its schema. */
  static async checkpointFile(path: string): Promise<void> {
    const sqlite: Sqlite = await openSqlite(path);

    try {
      const result = sqlite.query<SqliteRow, []>('PRAGMA wal_checkpoint(TRUNCATE)').get();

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
    this.assertActive();

    return this.sqlite.transaction(() => this.readContentIdentity()).deferred();
  }

  private readContentIdentity(): string {
    const hash = new CryptoHasher('sha256').update(this.schemaIdentity());

    const tables = this.sqlite
      .query<SqliteRow, []>(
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
        identity: reference.schemaIdentity(),
        structure: await schemaStructure(async (sql, params) =>
          reference.sqlite.prepare<SqliteRow, SqliteBinding[]>(sql).all(...params)
        )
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

      // oxlint-disable-next-line study/turso-compatible-sql -- Hardens reading an untrusted local snapshot file.
      sqlite.exec('PRAGMA trusted_schema = OFF;');

      if (candidate.schemaSqlIdentity() !== reference.sql)
        throw new TypeError('Unsupported snapshot schema');

      const expected = reference.identity;

      if (candidate.schemaIdentity() !== expected)
        throw new TypeError('Unsupported snapshot schema');

      // oxlint-disable-next-line study/turso-compatible-sql -- Restores the local snapshot file's defaults.
      sqlite.exec('PRAGMA trusted_schema = ON; PRAGMA foreign_keys = ON;');

      const integrity = candidate.sqlite.query<SqliteRow, []>('PRAGMA integrity_check').all();

      if (
        integrity.length !== 1 ||
        integrity[0]?.integrity_check !== 'ok' ||
        // oxlint-disable-next-line study/turso-compatible-sql -- Validates a local SQLite snapshot file.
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

    return Db.connect(path, (db) =>
      // oxlint-disable-next-line study/turso-compatible-sql -- Local snapshot file; see open.
      db.sqlite.exec('PRAGMA foreign_keys = ON; PRAGMA recursive_triggers = ON;')
    );
  }

  private observeIds(): void {
    const high = this.sqlite
      .query<SqliteRow, []>('SELECT max(seq) AS high FROM sqlite_sequence')
      .get()?.high;

    if (typeof high === 'bigint') this.ids.observe(high);
  }

  get orm(): QueryOrm {
    this.assertActive();

    return this.database;
  }

  /** One immediate transaction; seeding and tests use it, the application uses DatabaseService. */
  transaction<T>(work: (tx: DbTransaction) => T): T {
    this.assertActive();

    let result!: T;

    this.database.transaction(
      (orm) => {
        result = work({ orm });

        if (isThenable(result)) throw new TypeError('transaction callback must be synchronous');
      },
      { behavior: 'immediate' }
    );

    return result;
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
  }
}

/** The query interface inside one `Db` transaction. */
export interface DbTransaction {
  readonly orm: QueryOrm;
}

function isThenable(value: unknown): boolean {
  if (value instanceof Promise) value.catch(() => {});

  return (
    value !== null &&
    (typeof value === 'object' || typeof value === 'function') &&
    typeof (value as { then?: unknown }).then === 'function'
  );
}
