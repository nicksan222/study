import { Injectable } from '@nestjs/common';
import { connect } from '@tursodatabase/sync';
import { sql } from 'drizzle-orm';
import { migrateAsync } from 'drizzle-orm/sqlite-core';
import { drizzle, tursoDatabaseSyncCodecs } from 'drizzle-orm/tursodatabase-sync';

import { ensurePrivateFile } from './files.ts';
import migrations from './generated/migrations.json' with { type: 'json' };
import { databaseRelations } from './relations.ts';
import { generatedId, observeIdentityInserts, ReplicaIds } from './replica-ids.ts';
import { readSchema, verifySchema } from './replica-schema.ts';
import type { Schema } from './replica-schema.ts';
import { ReplicaValidationError } from './sqlite-strategy.service.ts';
import { LocalSqlite } from './sqlite-strategy.service.ts';
import type { Destination, LocalDatabase, SqliteStrategy } from './sqlite-strategy.service.ts';
import { TursoSync, verifyPreferences } from './turso-sync.ts';

function tursoCodecs(ids: ReplicaIds) {
  return {
    ...tursoDatabaseSyncCodecs,
    'integer:boolean': {
      ...tursoDatabaseSyncCodecs['integer:boolean'],
      normalize: (value: unknown) => value === 1n || value === 1
    },
    blob: {
      ...tursoDatabaseSyncCodecs.blob,
      normalize: (value: Uint8Array) =>
        new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
    },
    integer: {
      ...tursoDatabaseSyncCodecs.integer,
      normalizeParam: (value: unknown) => (value === generatedId ? ids.next(Date.now()) : value)
    }
  };
}

/** One schema cache per Nest application. Remote credentials belong to individual handles. */
@Injectable()
export class Turso implements SqliteStrategy {
  readonly sidecars = ['-wal-revert', '-info', '-changes'];

  hasSyncHistory(path: string) {
    return Bun.file(path + '-info').exists();
  }

  private fresh?: Schema;
  private rebuilt?: Schema;

  private async expectedSchema(actual: Schema) {
    this.fresh ??= await buildSchema(initialMigrations);
    // Turso rewrites trigger formatting when ALTER TABLE renames the quiz table.
    // Compare the entire catalog to one history, including after a restart.
    const quiz = 'material_quiz_responses';

    if (actual.objects.get(quiz) === this.fresh.objects.get(quiz)) return this.fresh;

    return (this.rebuilt ??= await buildSchema(migrations));
  }

  /**
   * Open locally, even with unsent edits. Only an explicit sync supplies a remote.
   * A pull replaces local pages, so it must pass the same checks as a cold open.
   */
  async open(path: string, purpose: 'library' | 'device' = 'library') {
    // A pre-sync SQLite file has no history to upload. Keep its writes local.
    if (purpose === 'library' && !(await prepareReplica(path))) return new LocalSqlite().open(path);

    const replicate = purpose === 'library';
    const ids = ReplicaIds.standalone();
    const session = new TursoSync();
    const client = await connect(replicate ? session.options(path) : { path });

    client.defaultSafeIntegers(true);
    const orm = drizzle({
      client,
      relations: databaseRelations,
      codecs: tursoCodecs(ids)
    });

    observeIdentityInserts(orm._.session.dialect, ids);

    let closing: Promise<void> | undefined;
    let rejectedPull: ReplicaValidationError | undefined;
    const close = () => (closing ??= client.close());

    const initialize = async (afterPull = false) => {
      await migrate(orm);

      const actual = await readSchema(orm);
      const expected = await this.expectedSchema(actual);

      await verifySchema(orm, actual, expected);

      if (replicate && (afterPull || (await client.stats()).lastPullUnixTime != null))
        await verifyPreferences(orm);

      // A restored library may contain IDs ahead of this device's clock.
      const row = await orm.get<{ high: bigint | null }>(
        sql`SELECT max(seq) AS high FROM sqlite_sequence`
      );

      if (row?.high != null) ids.observe(row.high);

      // A physical table swap in an older change log cannot be replayed on a peer.
      return expected === this.fresh;
    };

    async function validatePull() {
      try {
        if (!(await initialize(true))) throw new Error('Unsupported remote schema history');
      } catch (cause) {
        // The SDK already applied the pull. Never expose those pages to another caller.
        rejectedPull = new ReplicaValidationError('The pulled library failed validation', {
          cause
        });
        await close().catch((error: unknown) => {
          rejectedPull!.cause = new AggregateError([cause, error], 'Validation and close failed');
        });

        throw rejectedPull;
      }
    }

    const replayable = await initialize().catch(async (error: unknown) => {
      await close();

      throw error;
    });

    if (!replicate || !replayable) return { orm, close };

    return {
      get orm() {
        if (rejectedPull) throw rejectedPull;

        return orm;
      },
      close,
      async sync(remote: Destination) {
        if (rejectedPull) throw rejectedPull;

        return session.run(remote, orm, validatePull);
      }
    };
  }
}

// A new peer pushes its entire DDL log. Turso cannot replay a table swap
// against the other peers' live foreign keys. On an empty library create the
// final responses table directly while retaining Drizzle's migration history.
const initialMigrations = freshLibraryMigrations();

function freshLibraryMigrations() {
  const rebuild = migrations.find((m) => m.name === '20261213165455_validate_matching_answers');
  const temporary = '`__new_material_quiz_responses`';
  const original = '"material_quiz_responses"';
  const table = rebuild?.sql.find((statement) =>
    statement.trimStart().startsWith('CREATE TABLE ' + temporary)
  );

  if (!table) throw new Error('Missing quiz response table migration');

  return migrations.map((migration) => ({
    ...migration,
    sql:
      migration === rebuild
        ? migration.sql.filter((statement) => /^(DROP|CREATE) TRIGGER /.test(statement.trimStart()))
        : migration.sql.map((statement) =>
            statement.trimStart().startsWith('CREATE TABLE ' + original)
              ? table.replace(temporary, original)
              : statement
          )
  }));
}

async function migrate(orm: LocalDatabase, history?: typeof migrations) {
  // Table rebuilds temporarily break references. Recheck them before exposing the handle.
  await orm.run(sql`PRAGMA foreign_keys=OFF`);

  try {
    const initialized = await orm.get(
      sql`SELECT 1 FROM sqlite_schema WHERE name='material_quiz_responses' AND type='table'`
    );

    await migrateAsync(history ?? (initialized ? migrations : initialMigrations), orm);
  } finally {
    await orm.run(sql`PRAGMA foreign_keys=ON`);
  }

  await orm.run(sql`PRAGMA recursive_triggers=ON`);
}

async function buildSchema(history: typeof migrations) {
  const client = await connect({ path: ':memory:' });

  try {
    const db = drizzle({ client, relations: databaseRelations });

    await migrate(db, history);

    return await readSchema(db);
  } finally {
    await client.close();
  }
}

async function prepareReplica(path: string) {
  // The worker has no native sidecar files.
  if (path === ':memory:' || typeof Bun === 'undefined' || typeof Bun.version !== 'string')
    return true;

  const file = Bun.file(path);

  if ((await file.exists()) && file.size && !(await Bun.file(path + '-info').exists()))
    return false;

  for (const suffix of ['', '-wal', '-changes']) {
    const target = path + suffix;

    await ensurePrivateFile(target, Bun.file(target));
  }

  return true;
}
