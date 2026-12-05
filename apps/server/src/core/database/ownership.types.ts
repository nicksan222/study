export interface DatabaseLease {
  /** The canonical path the lease protects. */
  readonly path: string;
  release(): Promise<void>;
}

export interface CanonicalPath {
  /** The absolute path the database opens, with a symlinked file resolved to its target. */
  readonly canonical: string;
  /** The parent directory's device and inode plus the file name, equal for every alias. */
  readonly identity: string;
}
