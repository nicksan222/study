/** @file Applies a proposal with the required ownership checks. */

import type * as e from '@study/contracts';
import { StudyError } from '@study/contracts';
import { transaction } from '@study/server';
import type { Transaction } from '@study/server';
import { Option } from 'effect';

import type { Notes } from '#server/features/notes/index';
import { PageProposalsStore } from '#server/features/pages/store/index';
import { PageTransformsStore } from '#server/features/pages/store/transforms';

import { proposalCommitted } from './publication.ts';

export function applyProposalInTransaction(
  tx: Transaction,
  v: typeof e.applyProposalSchema.Type,
  relevantValid: boolean
) {
  return proposalCommitted(tx, tx.store(PageProposalsStore).applyProposal({ ...v, relevantValid }));
}

export function applyProposal(v: typeof e.applyProposalSchema.Type) {
  return transaction((tx) => {
    if (Option.isSome(tx.store(PageTransformsStore).findTransform(v)))
      throw new StudyError(
        'unsupported',
        'Note proposal application requires captured context coordination'
      );

    return proposalCommitted(tx, tx.store(PageProposalsStore).applyProposal(v));
  });
}

export function selectApplyProposal(
  notes: Option.Option<Pick<(typeof Notes)['Service'], 'applyPageProposal'>>,
  standalone: typeof applyProposal
) {
  return Option.getOrUndefined(notes)?.applyPageProposal ?? standalone;
}
