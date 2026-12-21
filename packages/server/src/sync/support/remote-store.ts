import type { RemoteObject } from '../sync.types.ts';

/**
 * The provider port: a flat namespace of immutable-by-convention objects plus one mutable `head`.
 * `put` with `ifVersion` writes only when the stored version still matches, or when nothing is
 * stored for `'absent'`; otherwise it rejects with `syncConflict()`.
 */
export abstract class RemoteStore {
  abstract get(name: string): Promise<RemoteObject | undefined>;
  abstract put(name: string, bytes: Uint8Array, ifVersion?: string | 'absent'): Promise<string>;
  abstract list(prefix: string): Promise<readonly string[]>;
}
