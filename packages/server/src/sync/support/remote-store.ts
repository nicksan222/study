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

  /**
   * How version `later` stands to `earlier`. A store whose versions cannot tell answers
   * `'follows'`. One whose reads can lag answers `'behind'` for an older version on the same
   * line of writes, which the engine retries later; one whose writes can, in a race, land on a
   * line readers later stop following answers `'diverged'` for a version off that line, so the
   * engine reports a conflict rather than taking it for an ordinary change to pull.
   */
  relation(_earlier: string, _later: string): VersionRelation {
    return 'follows';
  }
}

/** `later` is `earlier` or a write after it, an older read of its line, or on another line. */
export type VersionRelation = 'follows' | 'behind' | 'diverged';

/**
 * A `list` prefix split into the folder whose entries it lists, `''` for the root or a path
 * ending in `/`, and the start every listed name in that folder shares.
 */
export function listedFolder(prefix: string): { folder: string; start: string } {
  const slash = prefix.lastIndexOf('/');

  return { folder: prefix.slice(0, slash + 1), start: prefix.slice(slash + 1) };
}
