/** @file Page row access; its writes refresh live queries on `pages`. */

import { defineStore } from '@study/server';
import type { BoundStore } from '@study/server';

import { makeBackupRows } from './backup.ts';
import { makeBodyRetirementRows } from './body-retirement.ts';
import { makeMergeRows } from './merges.ts';
import { makePageRows } from './pages.ts';
import { makeTransformRows } from './transforms.ts';

export const PagesStore = defineStore(
  'pages',
  makePageRows,
  makeTransformRows,
  makeMergeRows,
  makeBodyRetirementRows,
  makeBackupRows
);

export type PagesStore = BoundStore<typeof PagesStore>;
