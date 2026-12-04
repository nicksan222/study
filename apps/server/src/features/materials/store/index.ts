/** @file Materials row access; its writes refresh live queries on `materials`. */

import { defineStore } from '@study/server';

import { makeBackupRows } from './backup.ts';
import { makeCitationRows } from './citations.ts';
import { makeDeletionOwnershipRows } from './deletion-ownership.ts';
import { makeDeletionRows } from './deletion.ts';
import { makeExportRows } from './export.ts';
import { makeGenerationCleanupRows } from './generation-cleanup.ts';
import { makeGenerationRows } from './generation.ts';
import { makeHistoryRows } from './history.ts';
import { makeLibraryRows } from './library.ts';
import { makeVersionRows } from './versions.ts';

export const MaterialsStore = defineStore(
  'materials',
  makeLibraryRows,
  makeVersionRows,
  makeCitationRows,
  makeGenerationRows,
  makeHistoryRows,
  makeDeletionRows,
  makeDeletionOwnershipRows,
  makeGenerationCleanupRows,
  makeBackupRows,
  makeExportRows
);
