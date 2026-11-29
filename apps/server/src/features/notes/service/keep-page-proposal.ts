/** @file Retains a page proposal as a copy after checking its captured evidence. */

import type * as editing from '@study/contracts';
import { StudyError } from '@study/contracts';
import { transaction } from '@study/server';

import {
  findProposalReceiptInTransaction,
  findTransformInTransaction,
  keepProposalInTransaction
} from '#server/features/pages/index';

import { readCapturedContext } from './context.ts';

export function keepPageProposal(value: typeof editing.keepProposalSchema.Type) {
  return transaction((tx) => {
    const replay = findProposalReceiptInTransaction(tx, {
      ...value,
      operation: 'keep'
    });

    if (replay) return replay;

    const request = findTransformInTransaction(tx, value);

    if (request) {
      if (request.cancelled)
        throw new StudyError('cancelled', 'Proposal generation is unavailable');

      readCapturedContext(tx, request.contextRequestId);
    }

    return keepProposalInTransaction(tx, value);
  });
}
