/** @file Lists retained generation requests and their remaining evidence. */

import type { noteGenerationPageInputSchema } from '@study/contracts';
import { StudyError } from '@study/contracts';
import { transaction } from '@study/server';

import { transformsInTransaction } from '#server/features/pages/index';

import { requireAvailableNote } from './availability.ts';
import { readCapturedContext } from './context.ts';

export function noteGenerations(input: typeof noteGenerationPageInputSchema.Type) {
  return transaction((tx) => {
    requireAvailableNote(tx, input.noteId);

    const items = transformsInTransaction(tx, input)
      .map((request) => ({
        requestId: request.id,
        contextRequestId: request.contextRequestId,
        state: 'available' as 'available' | 'unavailable' | 'retired',
        cancelled: request.cancelled,
        resultVersionId: request.editTargetVersionId === undefined ? request.resultVersionId : null,
        proposedVersionId:
          request.editTargetVersionId === undefined ? null : request.resultVersionId,
        baseVersionId: request.editTargetVersionId ?? null
      }))
      .map((item) => {
        if (item.state !== 'available' || item.contextRequestId === null) return item;

        try {
          readCapturedContext(tx, item.contextRequestId);

          return item;
        } catch (error) {
          if (
            error instanceof StudyError &&
            (error.kind === 'not_found' || error.kind === 'invalid_input')
          )
            return { ...item, state: 'unavailable' as const };

          throw error;
        }
      });
    const last = items.at(-1);
    const more =
      last && items.length === input.limit
        ? transformsInTransaction(tx, {
            ...input,
            limit: 1,
            before: last.requestId
          })
        : [];

    return { items, next: more.length && last ? last.requestId : null };
  });
}
