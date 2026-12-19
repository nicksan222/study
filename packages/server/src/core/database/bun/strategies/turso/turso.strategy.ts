import { Injectable, Logger } from '@nestjs/common';
import { sql } from 'drizzle-orm';

import { StudyError } from '#api/errors';
import { allDependencies } from '#api/protocol';

import { ChangeFeedService } from '../../../change-feed.service.ts';
import { libraryCodecs } from '../../../library-codecs.ts';
import { databaseRelations } from '../../../relations.ts';
import { syncBinding } from '../../../schema.ts';
import { DatabaseStrategy } from '../../../strategies/database.strategy.ts';
import type { Library, LibraryDatabase } from '../../../strategies/database.strategy.ts';
import { Db } from '../../db.ts';
import { openSqlite } from '../../sqlite-runtime.ts';

const logger = new Logger('TursoStrategy');

/**
 * The library on Turso's sync engine, served by Drizzle's Turso driver. After every transaction
 * it pushes the library's changes to the remote its sync binding names and pulls the remote's.
 */
@Injectable()
export class TursoStrategy extends DatabaseStrategy {
  constructor(private readonly feed: ChangeFeedService) {
    super();
  }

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

  async open(path: string): Promise<Library> {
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

      const orm: LibraryDatabase = drizzle({
        client,
        relations: databaseRelations,
        codecs: {
          ...libraryCodecs,
          // Turso reads blobs as Node buffers; return the plain bytes SQLite returns.
          blob: { ...libraryCodecs.blob, normalize: (bytes) => new Uint8Array(bytes) }
        }
      });

      // Table rebuilds need foreign keys off outside the migrator's transaction.
      await orm.run(sql`PRAGMA foreign_keys = OFF`);
      await Db.migrate(orm);
      await orm.run(sql`PRAGMA foreign_keys = ON`);

      let syncing = Promise.resolve();
      /** One sync after another, in the background. A failed sync is retried by the next. */
      const sync = () => {
        syncing = syncing
          .then(async () => {
            remote = await orm.select().from(syncBinding).get();

            if (!remote) return;

            await client.push();

            // Rows from elsewhere make every cached read stale.
            if (await client.pull()) this.feed.publish(allDependencies);
          })
          .catch((error: unknown) => {
            logger.warn(`Library sync failed: ${String(error)}`);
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
