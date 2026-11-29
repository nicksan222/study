/** @file Seeds execution viewers and merges commit hints with recovery reads. */

import type { databaseChanges } from '@study/server';
import type { Cause } from 'effect';
import { Effect, Queue, Stream } from 'effect';

export function executionUpdates(changes: Effect.Success<typeof databaseChanges>) {
  /** Seed each viewer, coalesce commit hints and periodically recover from missed hints. */
  function* watchExecutions(queue: Queue.Queue<void, Cause.Done>) {
    yield* Effect.acquireRelease(
      Effect.sync(() =>
        changes.subscribe(() => {
          Queue.offerUnsafe(queue, undefined);
        })
      ),
      (unsubscribe) => Effect.sync(unsubscribe)
    );
    yield* Queue.offer(queue, undefined);

    return yield* Effect.forever(
      Effect.sleep('1 second').pipe(Effect.andThen(Queue.offer(queue, undefined)))
    );
  }

  return Stream.callback<void>((queue) => Effect.gen(() => watchExecutions(queue)), {
    bufferSize: 1,
    strategy: 'sliding'
  });
}
