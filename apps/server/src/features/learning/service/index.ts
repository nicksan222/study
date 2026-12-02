/** @file Composes learning application operations behind the feature boundary. */

import type { historyVersionIdsSchema, MaterialId } from '@study/contracts';
import { defineService } from '@study/server';
import type { Transaction } from '@study/server';

import { LearningMaterialDeletionStore } from '#server/features/learning/store/material-deletion';
import { LearningMaterialHistoryStore } from '#server/features/learning/store/material-history';
import { PracticeBackupStore } from '#server/features/learning/store/practice-backup';

import { learningPracticeOperations } from './practice.ts';
import { learningQuizOperations } from './quizzes.ts';
import { learningReviewOperations } from './reviews.ts';

type VersionIds = typeof historyVersionIdsSchema.Type;

export const Learning = defineService(
  'study/Learning',
  {},
  () => ({
    ...learningPracticeOperations(),
    ...learningQuizOperations(),
    ...learningReviewOperations()
  }),
  {
    validateBackup: (tx: Transaction) => tx.store(PracticeBackupStore).backupQuiescent(undefined),
    // Synchronous participants that keep Material history and deletion cleanup inside Learning.
    prepareMaterialHistory: (tx: Transaction, ids: VersionIds) =>
      tx.store(LearningMaterialHistoryStore).prepare(ids),
    scrubMaterialHistory: (tx: Transaction, ids: VersionIds) => {
      tx.store(LearningMaterialHistoryStore).scrub(ids);
    },
    inspectMaterialHistory: (tx: Transaction, ids: VersionIds) =>
      tx.store(LearningMaterialHistoryStore).learningMaterialHistory(ids),
    prepareMaterialDeletion: (tx: Transaction, ids: readonly MaterialId[]) =>
      tx.store(LearningMaterialDeletionStore).prepare(ids),
    scrubMaterialDeletion: (tx: Transaction, ids: readonly MaterialId[]) => {
      tx.store(LearningMaterialDeletionStore).scrub(ids);
    }
  }
);
