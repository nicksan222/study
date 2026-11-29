/** @file Resolves an exam turn while its caller remains connected. */

import { StudyError } from '@study/contracts';
import { Effect } from 'effect';

import type { PendingExamTurns } from './written-exam-turns.ts';

export function makePendingExamTurn(pending: PendingExamTurns) {
  return (requestId: string) =>
    Effect.suspend(() => {
      const turn = pending.get(requestId);

      return turn
        ? Effect.succeed(turn)
        : Effect.fail(new StudyError('cancelled', 'Written exam request ended'));
    });
}
