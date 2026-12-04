/** @file Source row access; its writes refresh live queries on `sources`. */

import { defineStore } from '@study/server';

import { makeBackupRows } from './backup.ts';
import { makeDocumentRows } from './documents.ts';
import { makeExtractionRows } from './exact-extraction.ts';
import { makeExportRows } from './exports.ts';
import { makeHistoryRows } from './history.ts';
import { makeNoteSourceRows } from './note-sources.ts';
import { makeProcessingRows } from './processing.ts';
import { makeRecordingImportRows } from './recording.ts';
import { makeRetirementRows } from './retirement.ts';
import { makeSnapshotRows } from './snapshots.ts';
import { makeSourceRows } from './sources.ts';

export const SourcesStore = defineStore(
  'sources',
  makeSourceRows,
  makeDocumentRows,
  makeExportRows,
  makeProcessingRows,
  makeSnapshotRows,
  makeRecordingImportRows,
  makeHistoryRows,
  makeExtractionRows,
  makeNoteSourceRows,
  makeRetirementRows,
  makeBackupRows
);
