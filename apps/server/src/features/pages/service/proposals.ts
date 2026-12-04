/** @file Owns proposals within this feature. */

import type * as e from '@study/contracts';
import { StudyError } from '@study/contracts';
import { atomic } from '@study/server';
import type { Transaction } from '@study/server';

import { PagesStore } from '#server/features/pages/store/index';

import { proposalCommitted } from './publication.ts';

/** Note-owned proposals must go through the Notes service, which coordinates captured context. */
function assertStandalone(
  tx: Transaction,
  v: typeof e.proposalKeySchema.Type,
  action: 'application' | 'retention'
) {
  if (tx.store(PagesStore).findTransform(v) !== undefined)
    throw new StudyError(
      'unsupported',
      `Note proposal ${action} requires captured context coordination`
    );
}

export function pageProposalOperations() {
  return {
    proposal: atomic((tx, v: typeof e.proposalKeySchema.Type) => tx.store(PagesStore).proposal(v)),
    applyProposal: atomic((tx, v: typeof e.applyProposalSchema.Type) => {
      assertStandalone(tx, v, 'application');

      return proposalCommitted(tx, tx.store(PagesStore).applyProposal(v));
    }),
    keepProposal: atomic((tx, v: typeof e.keepProposalSchema.Type) => {
      assertStandalone(tx, v, 'retention');

      return proposalCommitted(tx, tx.store(PagesStore).keepProposal(v));
    })
  };
}
