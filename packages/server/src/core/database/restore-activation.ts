/** Host port: applies an accepted restore while the library is owned and still closed. */
export abstract class RestoreActivation {
  /** Replaces the library at `path` with the restore awaiting activation, when there is one. */
  abstract activate(path: string): Promise<void>;
  /** The token of the last applied restore, which fences revisions across a crash. */
  abstract appliedGeneration(path: string): Promise<string | undefined>;
}
