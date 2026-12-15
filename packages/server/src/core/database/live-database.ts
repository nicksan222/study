import { privateDirectory } from '../backups/backup-files.ts';
import { guardTransaction } from './db.ts';
import type {
  Destination,
  LocalDatabase,
  SqliteHandle,
  SqliteStrategy
} from './sqlite-strategy.service.ts';

export type { LocalDatabase } from './sqlite-strategy.service.ts';

// The browser worker shims Bun.file but has no native filesystem.
const native = typeof Bun !== 'undefined' && typeof Bun.version === 'string';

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
    return new LiveDatabase(path, await driver.open(path, 'library'));
  }

  static async openDevice(library: string, driver: SqliteStrategy): Promise<LiveDatabase> {
    const directory = library + '.device';

    if (library !== ':memory:' && native) await privateDirectory(directory);

    const path = library === ':memory:' ? library : !native ? directory : directory + '/state.db';

    return new LiveDatabase(path, await driver.open(path, 'device'));
  }

  get supportsSync(): boolean {
    return this.replica.sync !== undefined;
  }

  sync(remote: Destination): Promise<boolean> {
    return this.exclusive(() => {
      if (!this.replica.sync)
        throw new Error(
          'Local-only libraries require a full initial upload before synchronization'
        );

      return this.replica.sync(remote);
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
