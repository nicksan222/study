import { Injectable, Logger } from '@nestjs/common';
import { sql } from 'drizzle-orm';

import { StudyError } from '../../../../api/errors.ts';
import { Db, libraryCodecs } from '../../db.ts';
import { databaseRelations } from '../../relations.ts';
import { observeIdentityInserts, ReplicaIds } from '../../replica-ids.ts';
import { syncBinding } from '../../schema.ts';
import { openSqlite } from '../../sqlite-runtime.ts';
import { DatabaseEngine } from '../database-engine.ts';
import type { Library, LibraryDatabase } from '../database-engine.ts';

/**
 * The library on Turso's sync engine, served by Drizzle's Turso driver. After every transaction
 * it pushes the library's changes to the remote its sync binding names and pulls the remote's.
 */
@Injectable()
export class TursoEngine extends DatabaseEngine {
  private readonly logger = new Logger(TursoEngine.name);

  /** True when the library holds a sync binding, or Turso already keeps its files beside it. */
  async serves(path: string): Promise<boolean> {
    if (path === ':memory:') return false;

    if (await Bun.file(path + '-info').exists()) return true;

    if (!(await Bun.file(path).exists())) return false;

    const sqlite = await openSqlite(path, 'readonly');

    try {
      // A library from before sync bindings has no such table, and SQLite rejects naming it.
      return (
        sqlite.query("SELECT 1 FROM sqlite_schema WHERE name = 'sync_binding'").get() !== null &&
        sqlite.query('SELECT 1 FROM sync_binding').get() !== null
      );
    } finally {
      sqlite.close();
    }
  }

  async open(path: string, changed: () => void): Promise<Library> {
    await Db.prepare(path);

    const [{ connect }, { drizzle }] = await Promise.all([
      import('@tursodatabase/sync'),
      import('drizzle-orm/tursodatabase-sync')
    ]);
    let remote: typeof syncBinding.$inferSelect | undefined;
    // Turso asks for the remote each time it syncs; the binding can change while it is open.
    const client = await connect({
      path,
      clientName: 'study',
      url: () => remote?.url ?? null,
      authToken: async () => remote?.token ?? ''
    });

    try {
      client.defaultSafeIntegers(true);

      const ids = ReplicaIds.standalone();
      const codecs = libraryCodecs(ids);
      const orm: LibraryDatabase = drizzle({
        client,
        relations: databaseRelations,
        // Turso reads blobs as Node buffers; return the plain bytes SQLite returns.
        codecs: { ...codecs, blob: { ...codecs.blob, normalize: (bytes) => new Uint8Array(bytes) } }
      });

      observeIdentityInserts(orm._.session.dialect, ids);

      // Table rebuilds need foreign keys off outside the migrator's transaction.
      await orm.run(sql`PRAGMA foreign_keys = OFF`);
      await Db.migrate(orm);
      await orm.run(sql`PRAGMA foreign_keys = ON`);

      const stored = await orm.get<{ high: bigint | null }>(
        sql`SELECT max(seq) AS high FROM sqlite_sequence`
      );

      if (typeof stored?.high === 'bigint') ids.observe(stored.high);

      let syncing = Promise.resolve();
      /** One sync after another, in the background. A failed sync is retried by the next. */
      const sync = () => {
        syncing = syncing
          .then(async () => {
            remote = await orm.select().from(syncBinding).get();

            if (!remote) return;

            await client.push();

            if (await client.pull()) changed();
          })
          .catch((error: unknown) => {
            this.logger.warn(`Library sync failed: ${String(error)}`);
          });
      };
      const transaction = orm.transaction.bind(orm);

      orm.transaction = (work, config) => transaction(work, config).finally(sync);
      sync();

      return {
        orm,
        close: async () => {
          await syncing;
          await client.close();
        },
        // Turso's file carries its change log, which SQLite cannot open as a snapshot.
        copy: () =>
          Promise.reject(
            new StudyError('unsupported', 'A library on Turso cannot be copied to a snapshot')
          )
      };
    } catch (error) {
      await client.close();

      throw error;
    }
  }
}
