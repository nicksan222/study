import { CryptoHasher } from 'bun';
import type { Logger } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import type { SQLiteBunDatabase } from 'drizzle-orm/bun-sqlite';
import { migrateSync } from 'drizzle-orm/sqlite-core';

import migrations from '../generated/migrations.json' with { type: 'json' };
import { libraryCodecs } from '../library-codecs.ts';
import { databaseRelations } from '../relations.ts';
import {
  contentIdentity,
  schemaIdentity,
  SupportedSchema
} from '../snapshots/snapshot-identity.ts';
import type { SnapshotReader } from '../snapshots/snapshot-identity.ts';
import { preparePrivateFile, replaceFileWith, temporaryDirectory } from './files.ts';
import { openSqlite } from './sqlite-runtime.ts';
import type { Sqlite, SqliteRow } from './sqlite-runtime.ts';

type StudyOrm = SQLiteBunDatabase<typeof databaseRelations>;

type QueryOrm = Omit<StudyOrm, 'transaction'>;

const initialLibrary = Bun.file(new URL('../../../../drizzle/initial.sqlite', import.meta.url));

/** A SQLite file on Drizzle's synchronous Bun driver: migration, snapshots and validation. */
export class Db {
  private static snapshotSchema: SupportedSchema | undefined;
  readonly path: string;
  readonly sqlite: Sqlite;
  private readonly database: StudyOrm;
  private readonly reader: SnapshotReader = {
    rows: (query) => this.sqlite.prepare<SqliteRow, []>(query).iterate(),
    exec: (statements) => {
      this.sqlite.exec(statements);
    },
    sha256: () => new CryptoHasher('sha256')
  };

  private constructor(sqlite: Sqlite, path: string, logger?: Logger) {
    this.sqlite = sqlite;
    this.path = path;
    this.database = drizzle({
      client: sqlite,
      relations: databaseRelations,
      codecs: libraryCodecs,
      logger
    });
  }

  /** Create the library file from the migrated template when it does not exist yet. */
  static prepare(path: string): Promise<void> {
    return preparePrivateFile(path, initialLibrary);
  }

  /** `logger` sees every statement Drizzle runs, migrations included. */
  static async open(path: string, logger?: Logger): Promise<Db> {
    if (path !== ':memory:') await Db.prepare(path);

    const migrate = (db: Db) => {
      // SQLite table rebuilds must disable foreign keys before the migrator's transaction.
      db.sqlite.exec('PRAGMA busy_timeout = 30000; PRAGMA foreign_keys = OFF;');
      migrateSync(migrations, db.database._.session);
      db.sqlite.exec(
        'PRAGMA foreign_keys = ON; PRAGMA recursive_triggers = ON; PRAGMA journal_mode = WAL;'
      );
    };

    return Db.connect(path, migrate, logger);
  }

  /** Opens a connection and lets `setup` prepare it. */
  private static async connect(
    path: string,
    setup: (db: Db) => void,
    logger?: Logger
  ): Promise<Db> {
    const sqlite = await openSqlite(path);

    try {
      const db = new Db(sqlite, path, logger);

      setup(db);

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

  /**
   * Writes one consistent, compacted copy of the committed library, WAL pages included, to an
   * owner-only file at `path`. SQLite streams it page by page, so no size bound is needed.
   */
  snapshot(path: string): Promise<void> {
    return replaceFileWith(path, (temporary) => {
      this.sqlite.query('VACUUM INTO ?').run(temporary);
    });
  }

  /** Stable logical fingerprint, independent of WAL/checkpoint and backup header counters. */
  contentIdentity(): string {
    return this.sqlite.transaction(() => contentIdentity(this.reader)).deferred();
  }

  /** Exact migrator-owned schema identity, including Drizzle receipts and trigger SQL. */
  schemaIdentity(): string {
    return schemaIdentity(this.reader);
  }

  /** Migrations are fixed for this process; retain only trusted fingerprints, never a connection. */
  private static async supportedSnapshotSchema(): Promise<SupportedSchema> {
    if (Db.snapshotSchema) return Db.snapshotSchema;

    await using folder = await temporaryDirectory('study-schema-');
    const reference = await Db.open(folder.path + '/reference.sqlite');

    try {
      return (Db.snapshotSchema = new SupportedSchema(reference.reader));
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
      const supported = await Db.supportedSnapshotSchema();

      supported.validate(candidate.reader);

      return supported.identity;
    } finally {
      sqlite.close(true);
    }
  }

  /** Open only after a caller has compared the untrusted file's schema to the supported schema. */
  static async openSnapshot(path: string): Promise<Db> {
    await Db.validateSnapshot(path);

    return Db.connect(path, (db) =>
      db.sqlite.exec('PRAGMA foreign_keys = ON; PRAGMA recursive_triggers = ON;')
    );
  }

  get orm(): QueryOrm {
    return this.database;
  }

  /** One immediate transaction; seeding and tests use it, the application uses DatabaseService. */
  transaction<T>(work: (tx: DbTransaction) => T): T {
    let result!: T;

    this.database.transaction(
      (tx) => {
        result = work(tx);

        // Drizzle's synchronous driver would commit before a promise settles; roll back instead.
        if (typeof (result as { then?: unknown } | null)?.then === 'function') {
          if (result instanceof Promise) result.catch(() => {});

          throw new TypeError('transaction callback must be synchronous');
        }
      },
      { behavior: 'immediate' }
    );

    return result;
  }

  /** Executes connection-local SQL outside a transaction. */
  exec(statement: string): void {
    this.sqlite.exec(statement);
  }

  /** Leaves everything in the main file, so it stands alone once closed. */
  detach(): void {
    this.sqlite.exec('PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode = DELETE;');
  }

  /** Rebuilds the detached file without its free pages. */
  compact(): void {
    this.detach();
    this.sqlite.exec('VACUUM;');
  }

  close(): void {
    // Strict close prevents outstanding statements from silently retaining connection locks.
    this.sqlite.close(true);
  }
}

/** The Drizzle transaction inside one `Db` transaction. */
export type DbTransaction = Parameters<Parameters<StudyOrm['transaction']>[0]>[0];
