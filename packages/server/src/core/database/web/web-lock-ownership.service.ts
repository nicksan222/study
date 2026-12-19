import { Injectable } from '@nestjs/common';

import { StudyError } from '#api/errors';

import type { DatabaseLease } from '../database.types.ts';
import { OwnershipService } from '../ownership.service.ts';

/**
 * Exclusive ownership of a database path among the tabs and workers of one origin, held as a
 * Web Lock the browser releases when its holder goes away. A held lock always fails closed.
 */
@Injectable()
export class WebLockOwnershipService extends OwnershipService {
  async acquire(path: string): Promise<DatabaseLease> {
    if (path === ':memory:') return { path, release: async () => {} };

    const acquired = Promise.withResolvers<boolean>();
    const held = Promise.withResolvers<void>();
    const finished = navigator.locks
      .request(`study:${path}`, { ifAvailable: true }, (lock) => {
        acquired.resolve(lock !== null);

        return lock === null ? undefined : held.promise;
      })
      .catch(acquired.reject);

    if (!(await acquired.promise))
      throw new StudyError('transient', 'Database ownership is unavailable');

    return {
      path,
      release: async () => {
        held.resolve();
        await finished;
      }
    };
  }
}
