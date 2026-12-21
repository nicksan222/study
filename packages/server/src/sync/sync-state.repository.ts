import { syncStateSchema } from './sync-state.repository.schema.ts';
import type { SyncState } from './sync-state.repository.schema.ts';

/** Decodes a stored state; a file that no longer matches the schema reads as not connected. */
export function decodeSyncState(text: string): SyncState | undefined {
  try {
    return syncStateSchema.safeParse(JSON.parse(text)).data;
  } catch {
    return undefined;
  }
}

/**
 * Host port over each provider's connection: its tokens and the manifest last agreed on. It is
 * kept outside the library, so a synced copy never carries this device's tokens or sync position.
 */
export abstract class SyncStateStore {
  abstract read(provider: string): Promise<SyncState | undefined>;
  abstract write(provider: string, state: SyncState): Promise<void>;
  abstract remove(provider: string): Promise<void>;
}
