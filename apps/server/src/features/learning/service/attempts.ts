/** @file Pages quiz attempts by their durable cursor. */

import type { attemptsInputSchema } from '@study/contracts';
import type { useStore } from '@study/server';
import { Effect } from 'effect';

import type { AttemptStore } from '#server/features/learning/store/index';

export function makeAttempts(
  attempts: Effect.Success<ReturnType<typeof useStore<typeof AttemptStore>>>
) {
  return Effect.fnUntraced(function* (input: typeof attemptsInputSchema.Type) {
    const items = yield* attempts.attempts(input);

    const last = items.at(-1);

    const more =
      last && items.length === input.limit
        ? yield* attempts.attempts({ ...input, cursor: last.attempt.id, limit: 1 })
        : [];

    return { items, nextCursor: more.length && last ? last.attempt.id : null };
  });
}
