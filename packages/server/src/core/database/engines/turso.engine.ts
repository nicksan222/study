import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';

import { StudyError } from '../../../api/errors.ts';
import { Db } from '../db.ts';
import { temporaryDirectory } from '../files.ts';
import { syncBinding } from '../schema.ts';
import { openSqlite } from '../sqlite-runtime.ts';
import type { SqliteRow } from '../sqlite-runtime.ts';
import { ReplicatedEngine } from './database-engine.ts';
import type { EngineHandle, LibraryDatabase } from './database-engine.ts';
import { LocalEngine } from './local.engine.ts';
import { openTurso, tursoExecutor } from './turso-client.ts';
import type { TursoRemote } from './turso-client.ts';

/** Turso stores its own SQL text and bookkeeping tables, not the migrations' original DDL. */
const bookkeeping = sql`name NOT LIKE 'turso#_cdc%' ESCAPE '#'
  AND name NOT LIKE '#_#_turso#_internal#_%' ESCAPE '#'
  AND name NOT LIKE 'sqlite#_autoindex#_turso#_cdc%' ESCAPE '#'`;

/**
 * The schema as both engines report it: every object, each table's columns and the applied
 * migrations. Turso re-renders stored DDL, so this is what a library on Turso can be checked by.
 */
async function schemaStructure(orm: LibraryDatabase): Promise<string> {
  const objects = await orm.all<{ type: string; name: string }>(
    sql`SELECT type,name,tbl_name FROM sqlite_schema WHERE ${bookkeeping} ORDER BY type,name`
  );
  const columns = [];

  for (const object of objects)
    if (object.type === 'table')
      columns.push(
        await orm.all(
          sql`SELECT name,upper(type) AS type,"notnull",pk FROM pragma_table_info(${object.name}) ORDER BY cid`
        )
      );

  const migrated = await orm.all(
    sql`SELECT id,name,hash,created_at FROM __drizzle_migrations ORDER BY id`
  );

  return JSON.stringify({ objects, columns, migrated }, (_, value: unknown) =>
    typeof value === 'bigint' || typeof value === 'number' ? String(value) : value
  );
}

/**
 * The library on the Turso sync engine. It serves a file once the library holds a sync binding,
 * and from then on: Turso keeps its own change log beside the file. Without a binding it records
 * changes and never opens a network connection.
 */
@Injectable()
export class TursoEngine extends ReplicatedEngine {
  private reference?: Promise<string>;

  constructor(private readonly local: LocalEngine) {
    super();
  }

  /**
   * True when the library holds a sync binding, or Turso has already opened it (its `-info`
   * file exists). The local engine never opens a file Turso has taken over.
   */
  async serves(path: string): Promise<boolean> {
    if (path === ':memory:') return false;

    if (await Bun.file(path + '-info').exists()) return true;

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

  async open(path: string): Promise<EngineHandle> {
    await Db.prepare(path);

    let remote: TursoRemote | undefined;
    const client = await openTurso(
      path,
      () => remote,
      (input, init) => this.request(input, init)
    );

    try {
      const { orm, ids } = Db.serve(tursoExecutor(client));

      // Table rebuilds need foreign keys off outside the migrator's transaction, as locally.
      await orm.run(sql`PRAGMA foreign_keys = OFF`);
      await Db.migrate(orm);
      await orm.run(sql`PRAGMA foreign_keys = ON`);

      if ((await schemaStructure(orm)) !== (await this.supportedStructure()))
        throw new TypeError('Unsupported snapshot schema');

      const integrity = await orm.all<{ integrity_check: string }>(sql`PRAGMA integrity_check`);

      // Turso reports no foreign key violations, so integrity is the remaining check.
      if (integrity.length !== 1 || integrity[0]?.integrity_check !== 'ok')
        throw new TypeError('Invalid snapshot integrity');

      const resume = async () => {
        const stored = await orm.get<{ high: bigint | null }>(
          sql`SELECT max(seq) AS high FROM sqlite_sequence`
        );

        if (typeof stored?.high === 'bigint') ids.observe(stored.high);
      };

      await resume();

      return {
        orm,
        close: () => client.close(),
        // Turso's own copy keeps its change log and re-rendered schema; no local engine opens it.
        copy: () =>
          Promise.reject(
            new StudyError('unsupported', 'A library on Turso cannot be copied to a snapshot')
          ),
        sync: async () => {
          // The binding is library data: read it per exchange, so connecting needs no reopen.
          remote = await orm.select().from(syncBinding).get();

          if (!remote) return { pulled: false };

          await client.push();

          const pulled = await client.pull();

          // Rows another replica generated can carry later identities than any stored here.
          if (pulled) await resume();

          return { pulled };
        }
      };
    } catch (error) {
      await client.close();

      throw error;
    }
  }

  /** How this engine reaches its remote; a test replaces it to stay off the network. */
  protected request(...[input, init]: Parameters<typeof fetch>): Promise<Response> {
    return fetch(input, { ...init, signal: AbortSignal.timeout(30_000) });
  }

  /** Migrations are fixed for this process: the local engine's schema is the reference. */
  private supportedStructure(): Promise<string> {
    return (this.reference ??= (async () => {
      await using folder = await temporaryDirectory('study-schema-');
      const reference = await this.local.open(folder.path + '/reference.sqlite');

      try {
        return await schemaStructure(reference.orm);
      } finally {
        await reference.close();
      }
    })());
  }
}
