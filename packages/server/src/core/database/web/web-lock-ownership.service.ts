import { Injectable } from '@nestjs/common';

import { StudyError } from '#api/errors';

import type { DatabaseLease } from '../database.types.ts';
import { OwnershipService } from '../ownership.service.ts';

/**
 * How long the previous owner has to let go. A reloaded page starts its worker before the browser
 * has ended the old one, which takes longer while that one is busy, as when it draws a video.
 */
const HANDOVER_MS = 10_000;

/**
 * Exclusive ownership of a database path among the tabs and workers of one origin, held as a
 * Web Lock the browser releases when its holder goes away. A lock still held after the handover
 * fails closed.
 */
@Injectable()
export class WebLockOwnershipService extends OwnershipService {
  async acquire(path: string): Promise<DatabaseLease> {
    if (path === ':memory:') return { path, release: async () => {} };

    const acquired = Promise.withResolvers<void>();
    const held = Promise.withResolvers<void>();
    const finished = navigator.locks
      .request(`study:${path}`, { signal: AbortSignal.timeout(HANDOVER_MS) }, () => {
        acquired.resolve();

        return held.promise;
      })
      .catch(acquired.reject);

    try {
      await acquired.promise;
    } catch (cause) {
      throw new StudyError('transient', 'Database ownership is unavailable', { cause });
    }

    return {
      path,
      release: async () => {
        held.resolve();
        await finished;
      }
    };
  }
}
