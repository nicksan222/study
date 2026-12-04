/** @file Composes learning application operations behind the feature boundary. */

import type { historyVersionIdsSchema, MaterialId } from '@study/contracts';
import { defineService } from '@study/server';
import type { Transaction } from '@study/server';

import { LearningStore } from '#server/features/learning/store/index';

import * as practice from './practice.ts';
import * as quizzes from './quizzes.ts';
import * as reviews from './reviews.ts';

type VersionIds = typeof historyVersionIdsSchema.Type;

export const Learning = defineService(
  'study/Learning',
  {},
  () => ({ ...practice, ...quizzes, ...reviews }),
  {
    validateBackup: (tx: Transaction) => tx.store(LearningStore).assertPracticeQuiescent(),
    // Synchronous participants that keep Material history and deletion cleanup inside Learning.
    prepareMaterialHistory: (tx: Transaction, ids: VersionIds) =>
      tx.store(LearningStore).prepareMaterialHistory(ids),
    scrubMaterialHistory: (tx: Transaction, ids: VersionIds) =>
      tx.store(LearningStore).scrubMaterialHistory(ids),
    inspectMaterialHistory: (tx: Transaction, ids: VersionIds) =>
      tx.store(LearningStore).inspectMaterialHistory(ids),
    prepareMaterialDeletion: (tx: Transaction, ids: readonly MaterialId[]) =>
      tx.store(LearningStore).prepareMaterialDeletion(ids),
    scrubMaterialDeletion: (tx: Transaction, ids: readonly MaterialId[]) =>
      tx.store(LearningStore).scrubMaterialDeletion(ids)
  }
);
