/** @file Composes learning application operations behind the feature boundary. */

import { defineService, storeParticipants } from '@study/server';
import type { Transaction } from '@study/server';

import { LearningStore } from '#server/features/learning/store/index';

import * as practice from './practice.ts';
import * as quizzes from './quizzes.ts';
import * as reviews from './reviews.ts';

export const Learning = defineService(
  'study/Learning',
  { ...practice, ...quizzes, ...reviews },
  {
    validateBackup: (tx: Transaction) => tx.store(LearningStore).assertPracticeQuiescent(),
    // Synchronous participants that keep Material history and deletion cleanup inside Learning.
    ...storeParticipants(LearningStore, {
      prepareMaterialHistory: 'prepareMaterialHistory',
      scrubMaterialHistory: 'scrubMaterialHistory',
      inspectMaterialHistory: 'inspectMaterialHistory',
      prepareMaterialDeletion: 'prepareMaterialDeletion',
      scrubMaterialDeletion: 'scrubMaterialDeletion'
    })
  }
);
