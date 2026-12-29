import { Injectable } from '@nestjs/common';

import * as shortErrors from './errors.ts';

/**
 * The writing and drawing under way for each request. Terminating a run only takes effect between
 * its steps, so a step that takes long runs here, where deleting its request stops it at once.
 */
@Injectable()
export class ShortWorkService {
  /** What stops each piece of work, with the request it is for. */
  private readonly running = new Map<AbortController, string>();

  /** Does `work` until it ends, `signal` aborts or its request is stopped. */
  async run<T>(
    requestId: string,
    signal: AbortSignal,
    work: (signal: AbortSignal) => Promise<T>
  ): Promise<T> {
    const stop = new AbortController();

    this.running.set(stop, requestId);

    try {
      return await work(AbortSignal.any([signal, stop.signal]));
    } catch (error) {
      if (stop.signal.aborted) throw shortErrors.cancelled();

      throw error;
    } finally {
      this.running.delete(stop);
    }
  }

  stop(requestId: string): void {
    for (const [stop, owner] of this.running)
      if (owner === requestId) stop.abort(shortErrors.cancelled());
  }
}
