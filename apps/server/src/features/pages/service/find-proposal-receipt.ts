/** @file Reads an authored proposal receipt in the caller transaction. */

import type * as e from '@study/contracts';
import type { Transaction } from '@study/server';
import { Option } from 'effect';

import { PageProposalReceiptsStore } from '#server/features/pages/store/index';

export function findProposalReceiptInTransaction(
  tx: Transaction,
  v:
    | (typeof e.applyProposalSchema.Type & { operation: 'apply' })
    | (typeof e.keepProposalSchema.Type & { operation: 'keep' })
) {
  return Option.getOrNull(tx.store(PageProposalReceiptsStore).findProposalReceipt(v));
}
