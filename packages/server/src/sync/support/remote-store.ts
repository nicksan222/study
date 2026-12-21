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

/**
 * A `list` prefix split into the folder whose entries it lists, `''` for the root or a path
 * ending in `/`, and the start every listed name in that folder shares.
 */
export function listedFolder(prefix: string): { folder: string; start: string } {
  const slash = prefix.lastIndexOf('/');

  return { folder: prefix.slice(0, slash + 1), start: prefix.slice(slash + 1) };
}
