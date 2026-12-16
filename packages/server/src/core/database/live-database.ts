import { sql } from 'drizzle-orm';
import type { SQLiteAsyncDatabase } from 'drizzle-orm/sqlite-core';

import { Db, guardTransaction } from './db.ts';
import type { databaseRelations } from './relations.ts';

export type LocalDatabase = SQLiteAsyncDatabase<
  'async',
  { changes: number },
  typeof databaseRelations
>;

/** An open library file behind the async Drizzle interface every driver serves. */
export interface SqliteHandle {
  readonly orm: LocalDatabase;
  close(): Promise<void>;
}

/** Nest selects one driver. Each open owns its own transactions and credentials. */
export abstract class SqliteStrategy {
  abstract open(path: string): Promise<SqliteHandle>;
}

/** Local SQLite never starts replication, including when inspecting a backup. */
export class LocalSqlite extends SqliteStrategy {
  open(path: string): Promise<SqliteHandle> {
    return Db.openAsync(path, 'library');
  }
}

type Work<T> = (tx: LiveTransaction) => T | Promise<T>;

export interface LiveTransaction {
  readonly orm: Omit<LocalDatabase, 'transaction'>;
  transaction<T>(work: Work<T>): Promise<T>;
}

/** Serialize whole operations so a backup, pull or shutdown cannot split a transaction. */
export class LiveDatabase {
  private idle = Promise.resolve();
  private closing?: Promise<void>;

  private constructor(
    readonly path: string,
    private readonly replica: SqliteHandle
  ) {}

  static async open(path: string, driver: SqliteStrategy): Promise<LiveDatabase> {
    return new LiveDatabase(path, await driver.open(path));
  }

  /** Writes a compact, self-contained copy of the committed library; fails past `maximumBytes`. */
  async copy(path: string, maximumBytes: number): Promise<void> {
    await this.exclusive(async (orm) => {
      const pages = await orm.get<{ bytes: number | bigint }>(
        sql`SELECT page_count * page_size AS bytes FROM pragma_page_count(), pragma_page_size()`
      );

      if (Number(pages?.bytes ?? 0) > maximumBytes)
        throw new RangeError('Snapshot exceeds size bound');

      await Bun.file(path)
        .delete()
        .catch(() => {});
      await orm.run(sql`VACUUM INTO ${path}`);

      if (Bun.file(path).size > maximumBytes) {
        await Bun.file(path).delete();

        throw new RangeError('Snapshot exceeds size bound');
      }
    });
  }

  exclusive<T>(work: (orm: LocalDatabase) => Promise<T>): Promise<T> {
    if (this.closing) return Promise.reject(new Error('Database has closed'));

    const result = this.idle.then(() => work(this.replica.orm));

    this.idle = result.then(
      () => {},
      () => {}
    );

    return result;
  }

  transaction<T>(work: Work<T>): Promise<T> {
    return this.exclusive((orm) =>
      orm.transaction((tx) => inTransaction(tx, work), { behavior: 'immediate' })
    );
  }

  close(): Promise<void> {
    return (this.closing ??= this.idle.then(() => this.replica.close()));
  }
}

// The SQLite driver owns the outer transaction. A nested savepoint shares its
// parent's handle, so its capability must also expire on release or rollback.
export async function inTransaction<T>(orm: LocalDatabase, work: Work<T>): Promise<T> {
  let active = true;
  let childActive = false;
  const pending = new Set<Promise<unknown>>();
  const track = (operation: Promise<unknown>) => {
    pending.add(operation);
    const settled = () => pending.delete(operation);

    operation.then(settled, settled);
  };
  const assertAvailable = () => {
    if (!active) throw new Error('transaction scope has ended');

    if (childActive) throw new Error('transaction has an active nested scope');

    return true;
  };
  const guarded = guardTransaction(orm, assertAvailable, undefined, track);

  try {
    const result = await work({
      get orm() {
        assertAvailable();

        return guarded;
      },
      transaction: (nested) => {
        assertAvailable();

        // Savepoints are a stack on the same connection. Prevent other work on
        // this scope from entering a child's savepoint before it settles.
        childActive = true;
        const operation = orm
          .transaction((tx) => inTransaction(tx, nested))
          .finally(() => {
            childActive = false;
          });

        track(operation);

        return operation;
      }
    });

    if (pending.size) throw new Error('Transaction callback left unfinished database operations');

    return result;
  } finally {
    active = false;

    if (pending.size) await Promise.allSettled(pending);
  }
}
