/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Public transaction participants keep learning persistence behind its owning        │
 * │ feature.                                                                                 │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Keeps exact deletion behavior behind the owning feature boundary.                      │
 * │ - Preserves durable identities without retaining private captured content.               │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Native Workflow owns execution; public participants coordinate synchronous feature       │
 * │ transactions.                                                                            │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import type { MaterialId } from '@study/contracts';
import type { Transaction } from '@study/server';

import { LearningMaterialDeletionStore } from '#server/features/learning/store/material-deletion';

import {
  inspectMaterialHistory,
  prepareMaterialHistory,
  scrubMaterialHistory
} from './material-history.ts';

function prepareMaterialDeletion(tx: Transaction, ids: readonly MaterialId[]) {
  return tx.store(LearningMaterialDeletionStore).prepare(ids);
}

function scrubMaterialDeletion(tx: Transaction, ids: readonly MaterialId[]) {
  tx.store(LearningMaterialDeletionStore).scrub(ids);
}

export const materialDeletionParticipant = {
  inspectMaterialHistory,
  prepareMaterialHistory,
  scrubMaterialHistory,
  prepareMaterialDeletion,
  scrubMaterialDeletion
};
