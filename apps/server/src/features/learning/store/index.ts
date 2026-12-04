/** @file Learning row access; its writes refresh live queries on `learning`. */

import { defineStore } from '@study/server';

import { makeAttemptRows } from './attempts.ts';
import { makeCardRows } from './cards.ts';
import { makeMaterialRetirementRows } from './material-retirement.ts';
import { makePracticeRows } from './practice.ts';

export const LearningStore = defineStore(
  'learning',
  makePracticeRows,
  makeAttemptRows,
  makeCardRows,
  makeMaterialRetirementRows
);
