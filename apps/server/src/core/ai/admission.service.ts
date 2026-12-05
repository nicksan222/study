import { Injectable } from '@nestjs/common';

import { StudyError } from '../../api/errors.ts';
import {
  concurrencySettingsSchema,
  defaultConcurrencySettings
} from '../../settings/entities/concurrency-settings.entity.ts';
import type { ConcurrencySettings } from '../../settings/entities/concurrency-settings.entity.ts';
import type { AiWorkload, Waiter } from './admission.service.types.ts';

export type { AiWorkload } from './admission.service.types.ts';

/**
 * Bounds concurrent model calls and their waiting queue. Work beyond the queue is refused at once
 * with `rate_limited`, so callers can tell the user rather than wait without bound.
 */
@Injectable()
export class AdmissionService {
  private settings: ConcurrencySettings = defaultConcurrencySettings;
  private running = 0;
  private readonly waiting: Waiter[] = [];

  /** Applies new limits in place; work already admitted keeps running. */
  configure(settings: ConcurrencySettings): void {
    const parsed = concurrencySettingsSchema.safeParse(settings);

    if (!parsed.success)
      throw new StudyError('invalid_input', 'Invalid AI capacity', { cause: parsed.error });

    this.settings = parsed.data;
    this.wake();
  }

  get limits(): ConcurrencySettings {
    return this.settings;
  }

  async run<T>(
    work: () => Promise<T>,
    options: { readonly workload?: AiWorkload; readonly signal?: AbortSignal } = {}
  ): Promise<T> {
    await this.admit(options.workload ?? 'interactive', options.signal);

    try {
      return await work();
    } finally {
      this.running--;
      this.wake();
    }
  }

  private admit(workload: AiWorkload, signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) return Promise.reject(cancelled(signal));

    const { maxConcurrentAi, maxQueuedAi } = this.settings;
    const capacity =
      workload === 'bulk'
        ? Math.max(1, maxConcurrentAi + maxQueuedAi - 1)
        : maxConcurrentAi + maxQueuedAi;

    if (this.running + this.waiting.length >= capacity)
      return Promise.reject(
        new StudyError(
          'rate_limited',
          workload === 'bulk' ? 'Bulk AI capacity is full' : 'AI capacity is full',
          { resource: 'ai_capacity' }
        )
      );

    if (this.waiting.length === 0 && this.running < maxConcurrentAi) {
      this.running++;

      return Promise.resolve();
    }

    return new Promise((resolve, reject) => {
      const abort = () => {
        const index = this.waiting.indexOf(waiter);

        if (index >= 0) this.waiting.splice(index, 1);

        reject(cancelled(signal));
      };
      const waiter: Waiter = {
        start: () => {
          signal?.removeEventListener('abort', abort);
          resolve();
        }
      };

      this.waiting.push(waiter);
      signal?.addEventListener('abort', abort, { once: true });
    });
  }

  private wake(): void {
    while (this.running < this.settings.maxConcurrentAi) {
      const next = this.waiting.shift();

      if (!next) return;

      this.running++;
      next.start();
    }
  }
}

const cancelled = (signal?: AbortSignal) =>
  new StudyError('cancelled', 'AI request cancelled', { cause: signal?.reason });
