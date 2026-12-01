/** @file Owns proposals within this feature. */

import type * as e from '@study/contracts';
import { StudyError } from '@study/contracts';
import { atomic } from '@study/server';
import { Option } from 'effect';

import { PageComparisonsStore, PageProposalsStore } from '#server/features/pages/store/index';
import { PageTransformsStore } from '#server/features/pages/store/transforms';

import { proposalCommitted } from './publication.ts';

export function pageProposalOperations() {
  return {
    proposal: atomic((tx, v: typeof e.proposalKeySchema.Type) =>
      tx.store(PageProposalsStore).proposal(v)
    ),
    compareProposal: atomic((tx, v: typeof e.proposalKeySchema.Type) => {
      const p = tx.store(PageProposalsStore).proposal(v);

      return tx.store(PageComparisonsStore).comparison({
        beforeVersionId: p.baseVersionId,
        proposedVersionId: p.proposedVersionId,
        currentVersionId: p.currentVersionId
      });
    }),
    applyProposal: atomic((tx, v: typeof e.applyProposalSchema.Type) => {
      if (Option.isSome(tx.store(PageTransformsStore).findTransform(v)))
        throw new StudyError(
          'unsupported',
          'Note proposal application requires captured context coordination'
        );

      return proposalCommitted(tx, tx.store(PageProposalsStore).applyProposal(v));
    }),
    keepProposal: atomic((tx, v: typeof e.keepProposalSchema.Type) => {
      if (Option.isSome(tx.store(PageTransformsStore).findTransform(v)))
        throw new StudyError(
          'unsupported',
          'Note proposal retention requires captured context coordination'
        );

      return proposalCommitted(tx, tx.store(PageProposalsStore).keepProposal(v));
    })
  };
}
