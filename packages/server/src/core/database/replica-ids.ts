import { getTableColumns } from 'drizzle-orm';
import type { SQLiteDialect } from 'drizzle-orm/sqlite-core';

const epoch = Date.UTC(2025, 0, 1);

const writerBits = 22n;

const writerMask = (1n << writerBits) - 1n;

const maxId = (1n << 63n) - 1n;

// The per-connection Drizzle codec resolves this marker only for omitted IDs.
export const generatedId = Symbol('generatedId');

export const generatedIdDefault = (): typeof generatedId => generatedId;

/** Observe explicit identities before Drizzle binds any generated IDs in the same insert. */
export function observeIdentityInserts(dialect: SQLiteDialect, ids: ReplicaIds): void {
  const buildInsert = dialect.buildInsertQuery.bind(dialect);

  dialect.buildInsertQuery = (config) => {
    if (
      Array.isArray(config.values) &&
      getTableColumns(config.table).id?.defaultFn === generatedIdDefault &&
      (config.columnList === undefined || config.columnList.includes('id'))
    ) {
      for (const { id } of config.values) {
        if (typeof id === 'bigint') ids.observe(id);
      }
    }

    return buildInsert(config);
  };
}

/**
 * Positive SQLite rowids with a logical millisecond clock and a writer suffix.
 * A burst or a backward clock advances logical time instead of blocking the worker.
 * Coordinated replicas must use distinct writer numbers.
 */
export class ReplicaIds {
  private static nextWriter = BigInt(crypto.getRandomValues(new Uint32Array(1))[0]!) & writerMask;

  static standalone(): ReplicaIds {
    const writer = ReplicaIds.nextWriter;

    ReplicaIds.nextWriter = (writer + 1n) & writerMask;

    return new ReplicaIds(writer);
  }

  private tick = 0n;

  constructor(private readonly writer: bigint) {
    if (writer < 0n || writer > writerMask) throw new RangeError('Invalid SQLite writer number');
  }

  observe(id: bigint): void {
    const tick = id >> writerBits;

    if (tick > this.tick) this.tick = tick;
  }

  next(now: number): bigint {
    const tick = BigInt(now - epoch);

    this.tick = tick > this.tick ? tick : this.tick + 1n;
    const id = (this.tick << writerBits) | this.writer;

    if (id < 1n || id > maxId) throw new RangeError('SQLite identity range exhausted');

    return id;
  }
}
