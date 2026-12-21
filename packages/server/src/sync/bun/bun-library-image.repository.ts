import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';

import { DatabaseService } from '#core/database';
import {
  digest,
  durableWrite,
  join,
  privateDirectory,
  readJournal,
  snapshotIdentity,
  temporaryDirectory,
  writeJournal
} from '#core/database/bun';
import { backupIdSchema, MAX_BACKUP_BYTES, restoreTokenSchema } from '#system/api';

import { libraryBusy, libraryTooLarge, restartRequired } from '../errors.ts';
import { LibraryImage, pageGeometry } from '../library-image.repository.ts';
import { CHUNK_BYTES, remoteChunk } from '../support/manifest.ts';
import type { LibraryPages } from '../sync.types.ts';

/**
 * The library file read directly: a TRUNCATE checkpoint empties the write-ahead log, and a read
 * transaction held for the whole `open` keeps any later checkpoint from writing the file. Bun's
 * SQLite has no `sqlite_dbpage`, so a pulled image is staged as an accepted restore and becomes
 * the library at the next start, through the same activation a backup restore uses.
 */
@Injectable()
export class BunLibraryImage extends LibraryImage {
  constructor(private readonly database: DatabaseService) {
    super();
  }

  async restartPending(): Promise<boolean> {
    return (await readJournal(this.database.path + '.backups'))?.state === 'restart-required';
  }

  async open<T>(work: (pages: LibraryPages) => Promise<T>): Promise<T> {
    const path = this.database.path;
    const root = path + '.backups';

    if (await this.restartPending()) throw restartRequired();

    return this.database.attached(async (orm) => {
      const checkpoint = await orm.get<{ busy: bigint; log: bigint }>(
        sql`PRAGMA wal_checkpoint(TRUNCATE)`
      );

      if (checkpoint?.busy !== 0n || checkpoint.log !== 0n) throw libraryBusy();

      return orm.transaction(
        async (tx) => {
          // Reading page 1 starts the read transaction that pins the file.
          const { pageSize, pageCount } = await pageGeometry(tx);
          const file = Bun.file(path).slice(0, pageSize * pageCount);

          return work({
            pageSize,
            pageCount,
            read: (offset, length) => file.slice(offset, offset + length).bytes(),
            apply: async (size, count, chunks) => {
              const current = await file.bytes();
              const next = new Uint8Array(size * count);

              next.set(current.subarray(0, next.length));

              for (const [index, bytes] of chunks) next.set(bytes, index * CHUNK_BYTES);

              await stage(root, remoteChunk(0, current), remoteChunk(0, next));
            }
          });
        },
        { behavior: 'deferred' }
      );
    });
  }
}

/** Accepts `next` as a restore of the library whose current content is `current`. */
async function stage(
  root: string,
  current: Uint8Array<ArrayBuffer>,
  next: Uint8Array<ArrayBuffer>
): Promise<void> {
  if (current.length > MAX_BACKUP_BYTES || next.length > MAX_BACKUP_BYTES) throw libraryTooLarge();

  await using directory = await temporaryDirectory('study-sync-');
  const identity = async (name: string, bytes: Uint8Array) => {
    const path = join(directory.path, name);

    await Bun.write(path, bytes);

    return snapshotIdentity(path);
  };
  const target = await identity('current.sqlite', current);
  const restored = await identity('next.sqlite', next);

  await privateDirectory(root);
  await durableWrite(join(root, 'restore.sqlite'), next);
  await writeJournal(root, {
    state: 'restart-required',
    token: restoreTokenSchema.parse(crypto.randomUUID()),
    backupId: backupIdSchema.parse(crypto.randomUUID()),
    target,
    restored,
    sha256: digest(next)
  });
}
