import type { DatabaseLease } from './database.types.ts';

/** Host port: exclusive ownership of a database path for as long as its lease is held. */
export abstract class OwnershipService {
  /**
   * While another owner holds `path`, a server process fails with a `transient` `StudyError`
   * and a browser tab waits for its turn.
   */
  abstract acquire(path: string): Promise<DatabaseLease>;
}
