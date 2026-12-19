import type { DatabaseLease } from './database.types.ts';

/** Host port: exclusive ownership of a database path for as long as its lease is held. */
export abstract class OwnershipService {
  /** Fails with a `transient` `StudyError` while another owner holds `path`. */
  abstract acquire(path: string): Promise<DatabaseLease>;
}
