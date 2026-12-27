import { Injectable } from '@nestjs/common';
import init from '@sqlite.org/sqlite-wasm';
import type { BindableValue, Database, SAHPoolUtil, Sqlite3Static } from '@sqlite.org/sqlite-wasm';
import { migrateAsync } from 'drizzle-orm/sqlite-core';

import { sha256 } from '#core/crypto';

import migrations from '../generated/migrations.json' with { type: 'json' };
import type { SnapshotReader } from '../snapshots/snapshot-identity.ts';
import type { LibraryDatabase } from '../strategies/database.strategy.ts';
import { proxyDatabase } from '../strategies/proxy-database.ts';

/**
 * Files open at once: the library, its restore and recovery copies, two working copies, and
 * the journals SQLite keeps beside them.
 */
const poolCapacity = 12;

/** One synchronous SQLite WASM connection. */
class WasmConnection implements SnapshotReader {
  /** The connection served through Drizzle's asynchronous proxy driver. */
  readonly orm: LibraryDatabase;
  readonly sha256 = sha256;

  constructor(
    private readonly capi: Sqlite3Static['capi'],
    private readonly db: Database
  ) {
    this.orm = proxyDatabase({
      rows: (query, params: BindableValue[], mode) => [
        ...(mode === 'object' ? this.objects(query, params) : this.values(query, params))
      ],
      run: (query, params: BindableValue[]) => {
        Array.from(this.values(query, params));

        return { changes: this.db.changes() };
      }
    });
  }

  rows(query: string): Iterable<Record<string, unknown>> {
    return this.objects(query, []);
  }

  exec(statements: string): void {
    this.db.exec(statements);
  }

  close(): void {
    this.db.close();
  }

  private *objects(query: string, params: BindableValue[]): Generator<Record<string, unknown>> {
    for (const { names, values } of this.steps(query, params))
      yield Object.fromEntries(names.map((name, column) => [name, values[column]]));
  }

  private *values(query: string, params: BindableValue[]): Generator<unknown[]> {
    for (const { values } of this.steps(query, params)) yield values;
  }

  private *steps(query: string, params: BindableValue[]) {
    const { capi } = this;
    const statement = this.db.prepare(query);

    try {
      if (params.length > 0) statement.bind(params);

      // A statement without result columns has no names to read.
      const names = statement.columnCount > 0 ? statement.getColumnNames() : [];

      while (statement.step()) {
        // Integers are read as 64-bit values: `get` would round them to doubles.
        const values = names.map((_, column) =>
          capi.sqlite3_column_type(statement, column) === capi.SQLITE_INTEGER
            ? capi.sqlite3_column_int64(statement, column)
            : statement.get(column)
        );

        yield { names, values };
      }
    } finally {
      statement.finalize();
    }
  }
}

/**
 * SQLite compiled to WebAssembly and its files in the origin private file system, which only a
 * worker can open and only one owner at a time.
 */
@Injectable()
export class WasmSqlite {
  private sqlite: Promise<Sqlite3Static> | undefined;
  private files: Promise<SAHPoolUtil> | undefined;

  private pool(): Promise<SAHPoolUtil> {
    return (this.files ??= this.installPool());
  }

  /** The bytes of the database file at `path`, complete between transactions. */
  async read(path: string): Promise<Uint8Array> {
    return (await this.pool()).exportFile(path);
  }

  /** Whether a database file exists at `path`. */
  async has(path: string): Promise<boolean> {
    return (await this.pool()).getFileNames().includes(path);
  }

  /** Replaces the closed database file at `path`; one that does not fit leaves no file behind. */
  async write(path: string, bytes: Uint8Array): Promise<void> {
    const pool = await this.pool();
    let remaining: Uint8Array | undefined = bytes;

    await this.remove(path);
    // Imported in chunks, a failed write gives its space back; whole, it keeps it until restart.
    await pool.importDb(path, () => {
      const chunk = remaining;

      remaining = undefined;

      return Promise.resolve(chunk);
    });
  }

  /** Removes the closed database file at `path` and its journal, when they exist. */
  async remove(path: string): Promise<void> {
    const pool = await this.pool();

    for (const suffix of ['', '-journal']) pool.unlink(path + suffix);
  }

  /** Opens the file at `path`, creating it when absent; `:memory:` needs no storage. */
  async connect(path: string): Promise<WasmConnection> {
    const { capi, oo1 } = await this.load();
    const db = path === ':memory:' ? new oo1.DB(path) : new (await this.pool()).OpfsSAHPoolDb(path);

    return new WasmConnection(capi, db);
  }

  /** Opens the library at `path` at this version's schema. */
  async migrated(path: string): Promise<WasmConnection> {
    const connection = await this.connect(path);

    try {
      // SQLite table rebuilds must disable foreign keys before the migrator's transaction.
      connection.exec('PRAGMA foreign_keys = OFF;');
      await migrateAsync(migrations, connection.orm);
      connection.exec('PRAGMA foreign_keys = ON; PRAGMA recursive_triggers = ON;');

      return connection;
    } catch (error) {
      connection.close();

      throw error;
    }
  }

  protected init(): Promise<Sqlite3Static> {
    return init();
  }

  private load(): Promise<Sqlite3Static> {
    return (this.sqlite ??= this.init());
  }

  private async installPool(): Promise<SAHPoolUtil> {
    const pool = await (await this.load()).installOpfsSAHPoolVfs({ name: 'study' });

    await pool.reserveMinimumCapacity(poolCapacity);

    return pool;
  }
}
