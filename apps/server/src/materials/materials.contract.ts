import { z } from 'zod';

import { contentCountInputSchema } from '../api/content-count.ts';
import { allDependencies, mutation, query } from '../api/protocol.ts';
import { createInputSchema } from './dto/create-material.dto.ts';
import {
  materialDeletionKeySchema,
  requestMaterialDeletionSchema
} from './dto/delete-material.dto.ts';
import { exportMaterialVersionInputSchema } from './dto/export-material-version.dto.ts';
import {
  archiveInputSchema,
  materialInputSchema,
  materialsInputSchema,
  materialVersionInputSchema,
  materialVersionsInputSchema,
  unarchiveInputSchema
} from './dto/get-material.dto.ts';
import { historyOperationKeySchema, requestHistoryPruneSchema } from './dto/prune-history.dto.ts';
import {
  activeMaterialGenerationsInputSchema,
  materialGenerationKeySchema,
  requestMaterialGenerationInputSchema,
  retryMaterialGenerationInputSchema
} from './dto/request-material-generation.dto.ts';
import { writtenExamInputSchema } from './dto/take-written-exam.dto.ts';
import {
  materialDeletionPreviewSchema,
  materialDeletionSchema
} from './entities/material-deletion.entity.ts';
import {
  materialGenerationSchema,
  materialGenerationSnapshotSchema
} from './entities/material-generation.entity.ts';
import {
  historyPreviewSchema,
  historyPruneSchema,
  historyScopeSchema
} from './entities/material-history.entity.ts';
import { materialPageSchema, versionPageSchema } from './entities/material-page.entity.ts';
import { materialVersionFileSchema } from './entities/material-version-file.entity.ts';
import { materialDetailSchema, materialVersionDetailSchema } from './entities/material.entity.ts';
import { writtenExamResultSchema } from './entities/written-exam.entity.ts';

const reads = { dependencies: allDependencies, refresh: 'database' } as const;

const writes = { changes: ['materials'] } as const;

export const materialsContract = {
  count: query(contentCountInputSchema, z.bigint(), reads),
  exportMaterialVersion: query(exportMaterialVersionInputSchema, materialVersionFileSchema, reads),
  previewHistoryPrune: query(historyScopeSchema, historyPreviewSchema, reads),
  requestHistoryPrune: mutation(requestHistoryPruneSchema, historyPruneSchema, writes),
  historyPrune: query(historyOperationKeySchema, historyPruneSchema, reads),
  retryHistoryPrune: mutation(historyOperationKeySchema, historyPruneSchema, writes),
  previewDeletion: query(materialDeletionKeySchema, materialDeletionPreviewSchema, reads),
  requestDeletion: mutation(requestMaterialDeletionSchema, materialDeletionSchema, writes),
  deletion: query(materialDeletionKeySchema, materialDeletionSchema, reads),
  retryDeletion: mutation(materialDeletionKeySchema, materialDeletionSchema, writes),
  activeMaterialGenerations: query(
    activeMaterialGenerationsInputSchema,
    z.array(materialGenerationSnapshotSchema),
    reads
  ),
  materialGeneration: query(materialGenerationKeySchema, materialGenerationSnapshotSchema, reads),
  cancelMaterialGeneration: mutation(
    materialGenerationKeySchema,
    materialGenerationSnapshotSchema,
    writes
  ),
  retryMaterialGeneration: mutation(
    retryMaterialGenerationInputSchema,
    materialGenerationSnapshotSchema,
    writes
  ),
  writtenExam: mutation(writtenExamInputSchema, writtenExamResultSchema, { changes: 'external' }),
  requestMaterialGeneration: mutation(
    requestMaterialGenerationInputSchema,
    materialGenerationSchema,
    writes
  ),
  archive: mutation(archiveInputSchema, materialDetailSchema, writes),
  unarchive: mutation(unarchiveInputSchema, materialDetailSchema, writes),
  create: mutation(createInputSchema, materialDetailSchema, writes),
  get: query(materialInputSchema, materialDetailSchema, reads),
  version: query(materialVersionInputSchema, materialVersionDetailSchema, reads),
  list: query(materialsInputSchema, materialPageSchema, reads),
  versions: query(materialVersionsInputSchema, versionPageSchema, reads)
};
