/** @file Compares the proposal, base and current versions in one snapshot. */

import type * as e from '@study/contracts';
import { transaction } from '@study/server';

import { PageComparisonsStore, PageProposalsStore } from '#server/features/pages/store/index';

export function compareProposal(v: typeof e.proposalKeySchema.Type) {
  return transaction((tx) => {
    const p = tx.store(PageProposalsStore).proposal(v);

    return tx.store(PageComparisonsStore).comparison({
      beforeVersionId: p.baseVersionId,
      proposedVersionId: p.proposedVersionId,
      currentVersionId: p.currentVersionId
    });
  });
}
