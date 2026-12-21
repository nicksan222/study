import { Injectable } from '@nestjs/common';

import { DatabaseService } from '#core/database';

import type { SyncState } from '../sync-state.repository.schema.ts';
import { decodeSyncState, SyncStateStore } from '../sync-state.repository.ts';

/**
 * One JSON file per provider in the origin private file system, in a directory named after the
 * library, outside the SQLite pool that holds the library itself.
 */
@Injectable()
export class WebSyncStateStore extends SyncStateStore {
  constructor(private readonly database: DatabaseService) {
    super();
  }

  async read(provider: string): Promise<SyncState | undefined> {
    try {
      const handle = await (await this.directory()).getFileHandle(`${provider}.json`);

      return decodeSyncState(await (await handle.getFile()).text());
    } catch (error) {
      if (error instanceof DOMException && error.name === 'NotFoundError') return undefined;

      throw error;
    }
  }

  async write(provider: string, state: SyncState): Promise<void> {
    const handle = await (
      await this.directory()
    ).getFileHandle(`${provider}.json`, { create: true });
    const writable = await handle.createWritable();

    await writable.write(JSON.stringify(state));
    await writable.close();
  }

  async remove(provider: string): Promise<void> {
    try {
      await (await this.directory()).removeEntry(`${provider}.json`);
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'NotFoundError')) throw error;
    }
  }

  private async directory(): Promise<FileSystemDirectoryHandle> {
    const root = await navigator.storage.getDirectory();

    return root.getDirectoryHandle(`${encodeURIComponent(this.database.path)}.sync`, {
      create: true
    });
  }
}
