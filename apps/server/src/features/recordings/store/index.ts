/** @file Recording row access; its writes refresh live queries on `recordings`. */

import { defineStore } from '@study/server';

import { makeRecordingCopyRows } from './copy.ts';
import { makeRecordingPostRows } from './posts.ts';
import { makeRecordingRows } from './recordings.ts';

export const RecordingsStore = defineStore(
  'recordings',
  makeRecordingRows,
  makeRecordingPostRows,
  makeRecordingCopyRows
);
