import { Injectable } from '@nestjs/common';

import type { Transaction } from '#core/database';
import { DatabaseService } from '#core/database';
import {
  compactSnapshot,
  digest,
  durableWrite,
  inspectSnapshot,
  join,
  privateDirectory,
  readJournal,
  snapshotIdentity,
  temporaryDirectory,
  writeJournal
} from '#core/database/bun';
import { backupIdSchema, MAX_BACKUP_BYTES, restoreTokenSchema } from '#system/api';

import { libraryTooLarge, restartRequired } from '../errors.ts';
import { LibraryImage } from '../library-image.repository.ts';
import { CHUNK_BYTES, remoteChunk } from '../support/manifest.ts';
import type { LibraryPages } from '../sync.types.ts';

/**
 * A private copy of the library, prepared and then rebuilt the way a backup is, so nothing it
 * removed survives in free pages. Bun's SQLite has no `sqlite_dbpage`, so a pulled image is
 * staged as an accepted restore and becomes the library at the next start, through the same
 * activation a backup restore uses, and only if the library has not changed meanwhile.
 */
@Injectable()
export class BunLibraryImage extends LibraryImage {
  constructor(private readonly database: DatabaseService) {
    super();
  }

  async restartPending(): Promise<boolean> {
    return (await readJournal(this.database.path + '.backups'))?.state === 'restart-required';
  }

  async open<T>(
    prepare: (tx: Transaction) => Promise<void>,
    work: (pages: LibraryPages) => Promise<T>
  ): Promise<T> {
    const root = this.database.path + '.backups';

    if (await this.restartPending()) throw restartRequired();

    await using directory = await temporaryDirectory('study-sync-');
    const path = join(directory.path, 'library.sqlite');

    await this.database.copy(path, MAX_BACKUP_BYTES).catch((cause: unknown) => {
      throw cause instanceof RangeError ? libraryTooLarge() : cause;
    });

    // The library as copied: a pulled image replaces it only while it still has this content.
    const target = await snapshotIdentity(path);

    await inspectSnapshot(path, prepare);
    await compactSnapshot(path);

    const image = await Bun.file(path).bytes();
    const pageSize = pageSizeOf(image);

    return work({
      pageSize,
      pageCount: image.length / pageSize,
      read: async (offset, length) => image.slice(offset, offset + length),
      apply: async (size, count, chunks) => {
        const next = new Uint8Array(size * count);

        next.set(image.subarray(0, next.length));

        for (const [index, bytes] of chunks) next.set(bytes, index * CHUNK_BYTES);

        await stage(root, target, remoteChunk(0, next));
      }
    });
  }
}

/** The page size in a database header, where 1 stands for 65536. */
function pageSizeOf(image: Uint8Array): number {
  const size = (image[16]! << 8) | image[17]!;

  return size === 1 ? 65536 : size;
}

/** Accepts `next` as a restore of the library whose content identity is `target`. */
async function stage(root: string, target: string, next: Uint8Array<ArrayBuffer>): Promise<void> {
  if (next.length > MAX_BACKUP_BYTES) throw libraryTooLarge();

  await using directory = await temporaryDirectory('study-sync-');
  const path = join(directory.path, 'next.sqlite');

  await Bun.write(path, next);

  const restored = await snapshotIdentity(path);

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
