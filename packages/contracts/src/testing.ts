import { StudyError } from './errors.ts';
import type { LiveFrame } from './protocol.ts';

/** Yield authoritative snapshot values in order; an application failure ends the stream. */
export async function* snapshotValues<A>(frames: AsyncIterable<LiveFrame<A>>): AsyncGenerator<A> {
  for await (const frame of frames) {
    if (frame._tag !== 'Snapshot') continue;

    const { result } = frame;

    if (result._tag === 'Failure')
      throw new StudyError(result.failure.kind, result.failure.message, {
        retryAfterMs: result.failure.retryAfterMs,
        ...(result.failure.resource ? { resource: result.failure.resource } : {})
      });

    yield result.success;
  }
}
