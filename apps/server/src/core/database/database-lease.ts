import { DatabaseLease } from './ownership.service.ts';

/** The ownership lease of the open database; released after the connection closes. */
export class DatabaseLeaseHolder implements DatabaseLease {
  constructor(private readonly lease: DatabaseLease) {}

  get path(): string {
    return this.lease.path;
  }

  release(): Promise<void> {
    return this.lease.release();
  }
}
