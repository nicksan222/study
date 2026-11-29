/** @file Reads reply provenance and resolves availability of its captured input. */

import type { replyVersionInputSchema } from '@study/contracts';
import { StudyError } from '@study/contracts';
import { transaction } from '@study/server';

import { ReplyVersionStore } from '#server/features/notes/store/reply-versions';

import { readCapturedContext } from './context.ts';

export function replyVersion(input: typeof replyVersionInputSchema.Type) {
  return transaction((tx) => {
    const provenance = tx.store(ReplyVersionStore).replyVersion(input);

    if (provenance.state !== 'available') return provenance;

    try {
      readCapturedContext(tx, provenance.requestId);

      return provenance;
    } catch (error) {
      if (
        error instanceof StudyError &&
        (error.kind === 'not_found' || error.kind === 'invalid_input')
      )
        return { state: 'unavailable' as const, requestId: provenance.requestId };

      throw error;
    }
  });
}
