import type { Transaction } from '#core/database';
import type { BackupId } from '#system/api';

import type { LibraryPages, RestoreState, SyncCapabilities } from './sync.types.ts';

/**
 * The host port over the library's file image. `open` runs `prepare` in a transaction over a
 * private copy of the library and gives `work` that copy's pages; the live library is never
 * written. What `prepare` deletes leaves no trace in the pages, so it can remove what must
 * not leave the device.
 */
export abstract class LibraryImage {
  abstract readonly capabilities: SyncCapabilities;
  abstract open<T>(
    prepare: (tx: Transaction) => Promise<void>,
    work: (pages: LibraryPages) => Promise<T>
  ): Promise<T>;
  /** A pulled copy is staged and becomes the library at the next start. */
  abstract restartPending(): Promise<boolean>;
  /** What became of the restore `apply` staged as `id`. */
  abstract restoreState(id: BackupId): Promise<RestoreState>;
}
