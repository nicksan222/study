/** @file Fences workflow correlations and scrubs retired payloads within caller transactions. */

import type { WorkflowEvent } from '@study/contracts';
import type { Transaction } from '@study/server';
import { WorkflowRetirementStore } from '@study/server';

export function retireCorrelations(
  tx: Transaction,
  ids: readonly string[],
  eventTypes: readonly WorkflowEvent['type'][]
) {
  return tx.store(WorkflowRetirementStore).fence({ ids, eventTypes });
}

export function scrubRetiredCorrelations(tx: Transaction, ids: readonly string[]) {
  return tx.store(WorkflowRetirementStore).scrub(ids);
}

export function scrubRetiredCorrectionInputs(tx: Transaction, ids: readonly string[]) {
  return tx.store(WorkflowRetirementStore).scrubCorrectionInputs(ids);
}
