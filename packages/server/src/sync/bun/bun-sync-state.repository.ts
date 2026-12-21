import { Injectable } from '@nestjs/common';

import { DatabaseService } from '#core/database';
import { exists, join, privateDirectory, remove, replaceFile } from '#core/database/bun';

import type { SyncState } from '../sync-state.repository.schema.ts';
import { decodeSyncState, SyncStateStore } from '../sync-state.repository.ts';

/**
 * One owner-only JSON file per provider in a private directory beside the library file,
 * `<library>.sync/<provider>.json`, so backups, restores and synced copies never include it.
 */
@Injectable()
export class BunSyncStateStore extends SyncStateStore {
  constructor(private readonly database: DatabaseService) {
    super();
  }

  async read(provider: string): Promise<SyncState | undefined> {
    const path = this.path(provider);

    return (await exists(path)) ? decodeSyncState(await Bun.file(path).text()) : undefined;
  }

  async write(provider: string, state: SyncState): Promise<void> {
    await privateDirectory(this.directory());
    await replaceFile(this.path(provider), new TextEncoder().encode(JSON.stringify(state)));
  }

  remove(provider: string): Promise<void> {
    return remove(this.path(provider));
  }

  private directory(): string {
    return this.database.path + '.sync';
  }

  private path(provider: string): string {
    return join(this.directory(), `${provider}.json`);
  }
}
