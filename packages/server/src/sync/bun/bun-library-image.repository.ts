import { Injectable } from '@nestjs/common';

import { FileBackupsService } from '#core/backups/bun';
import type { Transaction } from '#core/database';
import { DatabaseService, inspectSnapshot, RestoreFiles, SnapshotStore } from '#core/database';
import { join, temporaryDirectory } from '#core/database/bun';
import type { BackupId } from '#system/api';

import { restartRequired } from '../errors.ts';
import { LibraryImage } from '../library-image.repository.ts';
import { CHUNK_BYTES, chunkLength, remoteChunk } from '../support/manifest.ts';
import type { LibraryPages, RestoreState } from '../sync.types.ts';

/**
 * A private copy of the library on disk, prepared and then rebuilt the way a backup is, so
 * nothing it removed survives in free pages. Chunks are read from the file as needed, never the
 * whole image at once. Bun's SQLite has no `sqlite_dbpage`, so a pulled image is written beside
 * the copy and staged through the backups service as an accepted restore: it is checked as a
 * restored backup is, and it becomes the library at the next start through the same
 * activation, only if the library has not changed meanwhile.
 */
@Injectable()
export class BunLibraryImage extends LibraryImage {
  readonly capabilities = { connect: true, apply: true };

  constructor(
    private readonly database: DatabaseService,
    private readonly backups: FileBackupsService,
    private readonly store: SnapshotStore
  ) {
    super();
  }

  async restartPending(): Promise<boolean> {
    return (await this.journal())?.state === 'restart-required';
  }

  async restoreState(id: BackupId): Promise<RestoreState> {
    const journal = await this.journal();

    if (journal?.backupId !== id) return 'abandoned';

    if (journal.state === 'restart-required') return 'pending';

    return journal.state === 'applied' ? 'applied' : 'abandoned';
  }

  async open<T>(
    prepare: (tx: Transaction) => Promise<void>,
    work: (pages: LibraryPages) => Promise<T>
  ): Promise<T> {
    if (await this.restartPending()) throw restartRequired();

    await using directory = await temporaryDirectory('study-sync-');
    const path = join(directory.path, 'library.sqlite');

    // `VACUUM INTO` copies page by page, so the library's size never bounds memory.
    await this.database.copy(path, Number.POSITIVE_INFINITY);

    // The library as copied: a pulled image replaces it only while it still has this content.
    const target = await this.store.use(path, async (snapshot) => {
      const identity = snapshot.contentIdentity();

      await inspectSnapshot(snapshot, prepare);
      snapshot.compact();

      return identity;
    });

    const file = Bun.file(path);
    const pageSize = pageSizeOf(await file.slice(16, 18).bytes());
    const size = file.size;

    return await work({
      pageSize,
      pageCount: size / pageSize,
      read: (offset, length) => file.slice(offset, offset + length).bytes(),
      apply: async (nextPageSize, nextPageCount, chunk) => {
        const next = join(directory.path, 'next.sqlite');
        const total = nextPageSize * nextPageCount;
        const sink = Bun.file(next).writer();

        try {
          for (let index = 0; index * CHUNK_BYTES < total; index++) {
            const offset = index * CHUNK_BYTES;

            sink.write(
              (await chunk(index)) ??
                remoteChunk(
                  index,
                  await file.slice(offset, offset + chunkLength(total, index)).bytes()
                )
            );
            await sink.flush();
          }
        } finally {
          await sink.end();
        }

        return this.backups.stageRestore(next, target);
      }
    });
  }

  private journal() {
    return new RestoreFiles(this.store, this.database.path).journal();
  }
}

/** The page size in a database header's bytes 16 and 17, where 1 stands for 65536. */
function pageSizeOf(field: Uint8Array): number {
  const size = (field[0]! << 8) | field[1]!;

  return size === 1 ? 65536 : size;
}
