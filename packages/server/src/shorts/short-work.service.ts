import { Injectable } from '@nestjs/common';

import * as shortErrors from './errors.ts';
import type { ShortWorkOwner } from './shorts.service.types.ts';

/**
 * The writing and drawing under way. Terminating a run only takes effect between
 * its steps, so a step that takes long runs here, where deleting what it is for stops it at once.
 */
@Injectable()
export class ShortWorkService {
  /** What stops each piece of work, with everything it is for. */
  private readonly running = new Map<AbortController, readonly ShortWorkOwner[]>();

  /** Does `work` until it ends, `signal` aborts or one of its owners is stopped. */
  async run<T>(
    owners: readonly ShortWorkOwner[],
    signal: AbortSignal,
    work: (signal: AbortSignal) => Promise<T>
  ): Promise<T> {
    const stop = new AbortController();

    this.running.set(stop, owners);

    try {
      return await work(AbortSignal.any([signal, stop.signal]));
    } catch (error) {
      if (stop.signal.aborted) throw shortErrors.cancelled();

      throw error;
    } finally {
      this.running.delete(stop);
    }
  }

  stop(owner: ShortWorkOwner): void {
    for (const [stop, owners] of this.running)
      if (owners.includes(owner)) stop.abort(shortErrors.cancelled());
  }
}
