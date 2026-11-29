/** @file Keeps a proposal with the required ownership checks. */

import type * as e from '@study/contracts';
import { StudyError } from '@study/contracts';
import { transaction } from '@study/server';
import type { Transaction } from '@study/server';
import { Option } from 'effect';

import type { Notes } from '#server/features/notes/index';
import { PageProposalsStore } from '#server/features/pages/store/index';
import { PageTransformsStore } from '#server/features/pages/store/transforms';

import { proposalCommitted } from './publication.ts';

export function keepProposalInTransaction(tx: Transaction, v: typeof e.keepProposalSchema.Type) {
  return proposalCommitted(tx, tx.store(PageProposalsStore).keepProposal(v));
}

export function keepProposal(v: typeof e.keepProposalSchema.Type) {
  return transaction((tx) => {
    if (Option.isSome(tx.store(PageTransformsStore).findTransform(v)))
      throw new StudyError(
        'unsupported',
        'Note proposal retention requires captured context coordination'
      );

    return keepProposalInTransaction(tx, v);
  });
}

export function selectKeepProposal(
  notes: Option.Option<Pick<(typeof Notes)['Service'], 'keepPageProposal'>>,
  standalone: typeof keepProposal
) {
  return Option.getOrUndefined(notes)?.keepPageProposal ?? standalone;
}
