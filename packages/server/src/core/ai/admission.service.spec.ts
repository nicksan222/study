import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, test } from 'vite-plus/test';

import { AdmissionService } from './admission.service.ts';

function heldWork() {
  const started = Promise.withResolvers<void>();
  const finished = Promise.withResolvers<void>();

  return {
    started: started.promise,
    finish: finished.resolve,
    run: () => {
      started.resolve();

      return finished.promise;
    }
  };
}

describe('AdmissionService', () => {
  let module: TestingModule;
  let admission: AdmissionService;

  beforeEach(async () => {
    module = await Test.createTestingModule({ providers: [AdmissionService] }).compile();
    admission = module.get(AdmissionService);
  });

  afterEach(async () => module.close());

  test('raises capacity in place and starts the oldest queued request first', async () => {
    admission.configure({ maxConcurrentAi: 1, maxQueuedAi: 2 });
    const active = heldWork();
    const oldest = heldWork();
    const order: string[] = [];
    const running = admission.run(active.run);

    await active.started;

    const queued = admission.run(() => {
      order.push('oldest');

      return oldest.run();
    });
    const later = admission.run(async () => {
      order.push('later');
    });

    admission.configure({ maxConcurrentAi: 2, maxQueuedAi: 2 });
    await oldest.started;
    expect(order).toEqual(['oldest']);
    oldest.finish();
    await Promise.all([queued, later]);
    expect(order).toEqual(['oldest', 'later']);
    active.finish();
    await running;
  });

  test('cancels a queued request and makes its place available again', async () => {
    admission.configure({ maxConcurrentAi: 1, maxQueuedAi: 1 });
    const active = heldWork();
    const running = admission.run(active.run);

    await active.started;

    const controller = new AbortController();
    const cause = new Error('The caller stopped waiting');
    let cancelledWorkRan = false;
    const cancelled = admission.run(
      async () => {
        cancelledWorkRan = true;
      },
      { signal: controller.signal }
    );

    controller.abort(cause);
    await expect(cancelled).rejects.toMatchObject({ kind: 'cancelled', cause });

    const replacement = admission.run(async () => 'replacement');

    active.finish();
    await expect(replacement).resolves.toBe('replacement');
    await running;
    expect(cancelledWorkRan).toBe(false);
  });

  test('keeps the final queue place available to interactive work', async () => {
    admission.configure({ maxConcurrentAi: 1, maxQueuedAi: 1 });
    const active = heldWork();
    const running = admission.run(active.run, { workload: 'bulk' });

    await active.started;
    await expect(
      admission.run(async () => 'extra bulk work', { workload: 'bulk' })
    ).rejects.toMatchObject({ kind: 'rate_limited', resource: 'ai_capacity' });

    const interactive = admission.run(async () => 'interactive work');

    active.finish();
    await expect(interactive).resolves.toBe('interactive work');
    await running;
  });
});
