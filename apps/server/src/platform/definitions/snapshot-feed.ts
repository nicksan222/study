/** @file Streams snapshot reads that follow committed database change hints. */

import { Effect, Queue, Stream } from 'effect';
import type { Duration } from 'effect';

import { Database, databaseChanges } from '#server/platform/database/database';

/** How one feed paces and filters its snapshots. */
type SnapshotFeedOptions<A> = {
  /** Minimum spacing between reads; hints that arrive meanwhile coalesce into one read. */
  readonly throttle?: Duration.Input;
  /** Suppress a snapshot the subscriber already holds. */
  readonly unchanged?: (previous: A, next: A) => boolean;
};

/** Hints on subscription, after each commit and every second; pending hints coalesce. */
function changeHints(changes: Effect.Success<typeof databaseChanges>) {
  return Stream.callback<void>(
    (queue) => {
      const hint = () => {
        Queue.offerUnsafe(queue, undefined);
      };
      const subscribe = Effect.sync(() => changes.subscribe(hint));

      return Effect.acquireRelease(subscribe, (unsubscribe) => Effect.sync(unsubscribe)).pipe(
        Effect.andThen(Queue.offer(queue, undefined)),
        Effect.andThen(
          Effect.forever(
            Effect.sleep('1 second').pipe(Effect.andThen(Queue.offer(queue, undefined)))
          )
        )
      );
    },
    { bufferSize: 1, strategy: 'sliding' }
  );
}

/**
 * Resolves to `feed(read, options)`: a stream that reads once on subscription, after each
 * coalesced commit hint, and at least once a second so a missed hint never strands a viewer.
 * `read` runs with the database the feed resolved with.
 */
export const snapshotFeed = Effect.map(
  Effect.all([databaseChanges, Database]),
  ([changes, database]) => {
    const hints = changeHints(changes);

    return <A, E, R>(
      read: () => Effect.Effect<A, E, R>,
      { throttle, unchanged }: SnapshotFeedOptions<A> = {}
    ): Effect.Effect<Stream.Stream<A, E, Exclude<R, Database>>> => {
      const paced = throttle
        ? Stream.throttle(hints, { units: 1, duration: throttle, cost: () => 1 })
        : hints;
      const snapshots = Stream.mapEffect(paced, read);

      return Effect.succeed(
        Stream.provideService(
          unchanged ? Stream.changesWith(snapshots, unchanged) : snapshots,
          Database,
          database
        )
      );
    };
  }
);
