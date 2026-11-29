/** @file Applies a retained page proposal after checking its evidence. */

import type * as editing from '@study/contracts';
import { StudyError } from '@study/contracts';
import { transaction } from '@study/server';

import { NoteContextValidityStore } from '#server/features/notes/store/context-validity';
import {
  findProposalReceiptInTransaction,
  findTransformInTransaction,
  applyProposalInTransaction
} from '#server/features/pages/index';

import { inputIsCurrent, readCapturedContext } from './context.ts';

export function applyPageProposal(value: typeof editing.applyProposalSchema.Type) {
  return transaction((tx) => {
    const replay = findProposalReceiptInTransaction(tx, {
      ...value,
      operation: 'apply'
    });

    if (replay) return replay;

    const request = findTransformInTransaction(tx, value);
    let relevantValid = true;

    if (request) {
      if (request.cancelled)
        throw new StudyError('cancelled', 'Proposal generation is unavailable');

      const context = readCapturedContext(tx, request.contextRequestId);

      relevantValid =
        context.inputs.every((item) => inputIsCurrent(tx, item.input)) &&
        tx
          .store(NoteContextValidityStore)
          .noteContextValidity({ requestId: request.contextRequestId });
    }

    return applyProposalInTransaction(tx, value, relevantValid);
  });
}
