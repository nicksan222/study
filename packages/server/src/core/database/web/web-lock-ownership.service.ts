import { Injectable, Optional } from '@nestjs/common';

import type { DatabaseLease } from '../database.types.ts';
import { OwnershipService } from '../ownership.service.ts';
import { LibraryStatusListener } from './library-status-listener.ts';

/**
 * Exclusive ownership of a database path among the tabs and workers of one origin, held as a
 * Web Lock the browser releases when its holder goes away. A held lock is waited for: the
 * reader closes the other tab, and this one takes over.
 */
@Injectable()
export class WebLockOwnershipService extends OwnershipService {
  constructor(@Optional() private readonly listener?: LibraryStatusListener) {
    super();
  }

  async acquire(path: string): Promise<DatabaseLease> {
    if (path === ':memory:') return { path, release: async () => {} };

    const name = `study:${path}`;
    const free = await hold(name, { ifAvailable: true });

    if (free) return { path, release: free };

    this.listener?.changed('waiting');
    const release = await hold(name, {});

    if (!release) throw new Error('A queued lock request was answered without its lock');

    this.listener?.changed('ready');

    return { path, release };
  }
}

/** Requests the lock and resolves with its release, or `undefined` when it is not available. */
async function hold(name: string, options: LockOptions) {
  const acquired = Promise.withResolvers<boolean>();
  const held = Promise.withResolvers<void>();
  const finished = navigator.locks
    .request(name, options, (lock) => {
      acquired.resolve(lock !== null);

      return lock === null ? undefined : held.promise;
    })
    .catch(acquired.reject);

  if (!(await acquired.promise)) return undefined;

  return async () => {
    held.resolve();
    await finished;
  };
}
