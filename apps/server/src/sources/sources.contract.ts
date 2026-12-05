import { z } from 'zod';

import { allDependencies, mutation, query } from '../api/protocol.ts';
import { importCapabilityInputSchema } from './dto/check-import-capability.dto.ts';
import { conversionStrategiesInputSchema } from './dto/convert-text.dto.ts';
import {
  currentExtractionInputSchema,
  exactExtractionInputSchema,
  extractionHistoryInputSchema,
  revisionExportInputSchema
} from './dto/extraction-inputs.dto.ts';
import { countSourcesInputSchema, sourcePageInputSchema } from './dto/list-sources.dto.ts';
import { sourcePreviewInputSchema } from './dto/preview-source.dto.ts';
import {
  sourceHistoryInputSchema,
  sourceHistoryRetireSchema
} from './dto/retire-source-history.dto.ts';
import {
  addLinkInputSchema,
  correctBlockInputSchema,
  createSourceInputSchema,
  replaceSourceInputSchema,
  requestProcessingInputSchema,
  sourceIdInputSchema
} from './dto/source-inputs.dto.ts';
import { conversionStrategySchema } from './entities/conversion-strategy.entity.ts';
import {
  exactExtractionSchema,
  extractionPageSchema,
  revisionExportSchema
} from './entities/extraction.entity.ts';
import { importCapabilitySchema } from './entities/import-capability.entity.ts';
import { sourceHistoryPreviewSchema } from './entities/source-history.entity.ts';
import { sourcePreviewSchema } from './entities/source-preview.entity.ts';
import {
  sourceProcessingJobSchema,
  sourceProcessingSchema
} from './entities/source-processing.entity.ts';
import {
  sourceDeletionPreviewSchema,
  sourceExportSchema,
  sourcePageSchema,
  sourceSchema
} from './entities/source.entity.ts';

const reads = { dependencies: allDependencies, refresh: 'database' } as const;

const writes = { changes: ['sources'] } as const;

export const sourcesContract = {
  conversionStrategies: query(
    conversionStrategiesInputSchema,
    z.array(conversionStrategySchema),
    reads
  ),
  previewHistory: query(sourceHistoryInputSchema, sourceHistoryPreviewSchema, reads),
  retireHistory: mutation(sourceHistoryRetireSchema, sourceHistoryPreviewSchema, writes),
  extractions: query(extractionHistoryInputSchema, extractionPageSchema, reads),
  exportRevision: query(revisionExportInputSchema, revisionExportSchema, reads),
  currentExtraction: query(currentExtractionInputSchema, exactExtractionSchema.nullable(), reads),
  extraction: query(exactExtractionInputSchema, exactExtractionSchema, reads),
  importCapability: query(importCapabilityInputSchema, importCapabilitySchema, reads),
  get: query(sourceIdInputSchema, sourceSchema, reads),
  preview: query(sourcePreviewInputSchema, sourcePreviewSchema, {
    dependencies: ['sources'],
    refresh: 'database'
  }),
  sourceExport: query(sourceIdInputSchema, sourceExportSchema, reads),
  find: query(sourceIdInputSchema, sourceSchema.nullable(), reads),
  list: query(sourcePageInputSchema, sourcePageSchema, reads),
  count: query(countSourcesInputSchema, z.bigint(), reads),
  sourceProcessing: query(sourceIdInputSchema, sourceProcessingJobSchema, reads),
  addLink: mutation(addLinkInputSchema, sourceSchema, writes),
  create: mutation(createSourceInputSchema, sourceSchema, writes),
  replaceSource: mutation(replaceSourceInputSchema, sourceProcessingSchema, writes),
  correctBlock: mutation(correctBlockInputSchema, sourceProcessingSchema, writes),
  previewDeletion: query(sourceIdInputSchema, sourceDeletionPreviewSchema, reads),
  delete: mutation(sourceIdInputSchema, z.boolean(), writes),
  requestProcessing: mutation(requestProcessingInputSchema, sourceProcessingSchema, writes)
};
