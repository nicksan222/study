/** @file Defines the shared AI admission service and bounded concurrency gate. The owner limits active and waiting work while releasing permits across failure, cancellation, and stream completion. */

import { StudyError } from '@study/contracts';
import type { ConcurrencySettings } from '@study/contracts';
import { Context, Effect, Layer, Option, Semaphore } from 'effect';

import { observeActiveAi } from '#server/platform/observability/index';

export const AiWorkload = Context.Reference<'interactive' | 'bulk'>('study/AiWorkload', {
  defaultValue: () => 'interactive'
});

export interface Admission {
  readonly run: <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<A, E | StudyError, R>;
}

interface ConfigurableAdmission extends Admission {
  readonly configure: (settings: ConcurrencySettings) => Effect.Effect<void, StudyError>;
}

export class AiAdmission extends Context.Service<AiAdmission, ConfigurableAdmission>()(
  'study/AiAdmission'
) {}

const validCapacity = (concurrency: number, waiting: number) =>
  Number.isInteger(concurrency) &&
  concurrency >= 1 &&
  concurrency <= 8 &&
  Number.isInteger(waiting) &&
  waiting >= 0 &&
  waiting <= 64;

const admitOrReject =
  (gate: Semaphore.Semaphore, message: string) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    gate
      .withPermitsIfAvailable(1)(effect)
      .pipe(
        Effect.flatMap(
          Option.match({
            onNone: () =>
              Effect.fail(new StudyError('rate_limited', message, { resource: 'ai_capacity' })),
            onSome: Effect.succeed
          })
        )
      );

/** Construct once per application, and reuse across runtime and worker restarts. */
export function makeAdmission(
  options: { concurrency?: number; maxWaiting?: number } = {}
): ConfigurableAdmission {
  let currentConcurrency = options.concurrency ?? 2;
  let currentWaiting = options.maxWaiting ?? 16;

  if (!validCapacity(currentConcurrency, currentWaiting))
    throw new RangeError('AI concurrency must be 1-8 and waiting capacity 0-64');

  // Only this semaphore owns scarce provider execution capacity.
  const permits = Semaphore.makeUnsafe(currentConcurrency);
  // Admission permits bound queued ownership; acquiring them never waits.
  const capacity = Semaphore.makeUnsafe(currentConcurrency + currentWaiting);
  const bulkCapacity = Semaphore.makeUnsafe(Math.max(1, currentConcurrency + currentWaiting - 1));
  const configuration = Semaphore.makeUnsafe(1);
  const admit = admitOrReject(capacity, 'AI capacity is full');
  const admitBulk = admitOrReject(bulkCapacity, 'Bulk AI capacity is full');

  return {
    configure: ({ maxConcurrentAi, maxQueuedAi }) =>
      configuration.withPermit(
        Effect.gen(function* () {
          if (!validCapacity(maxConcurrentAi, maxQueuedAi))
            return yield* Effect.fail(new StudyError('invalid_input', 'Invalid AI capacity'));

          if (maxConcurrentAi === currentConcurrency && maxQueuedAi === currentWaiting) return;

          // Resize the existing owners so active requests and queued cancellation stay intact.
          yield* capacity.resize(maxConcurrentAi + maxQueuedAi);
          yield* bulkCapacity.resize(Math.max(1, maxConcurrentAi + maxQueuedAi - 1));
          yield* permits.resize(maxConcurrentAi);
          currentConcurrency = maxConcurrentAi;
          currentWaiting = maxQueuedAi;
        }).pipe(Effect.uninterruptible)
      ),
    run: (effect) =>
      Effect.gen(function* () {
        const admitted = admit(permits.withPermit(observeActiveAi(effect)));

        return yield* (yield* AiWorkload) === 'interactive' ? admitted : admitBulk(admitted);
      })
  };
}

/** The layer captures an existing owner, not a new gate per layer build. */
export const admissionLayer = (admission: ConfigurableAdmission) =>
  Layer.succeed(AiAdmission, admission);

/** Refresh persisted capacity before admission without replacing the shared gate. */
export const withAdmissionSettings = (
  admission: ConfigurableAdmission,
  settings: Effect.Effect<ConcurrencySettings, StudyError>
): Admission => ({
  run: (effect) =>
    settings.pipe(Effect.flatMap(admission.configure), Effect.andThen(admission.run(effect)))
});
