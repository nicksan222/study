import { z } from 'zod';

import { sourceIdSchema } from '../../api/ids.ts';
import {
  extractionCursorSchema,
  extractionKeySchema,
  extractionRevisionSchema
} from '../entities/extraction.entity.ts';
import { sourceIdInputSchema } from './source-inputs.dto.ts';

export const exactExtractionInputSchema = extractionKeySchema;

export const extractionHistoryInputSchema = z.object({
  sourceId: sourceIdSchema,
  limit: z.int().min(1).max(100),
  before: extractionCursorSchema.optional()
});

export const revisionExportInputSchema = z.object({
  sourceId: sourceIdSchema,
  revision: extractionRevisionSchema
});

export const currentExtractionInputSchema = sourceIdInputSchema;

export type ExactExtractionInput = z.infer<typeof exactExtractionInputSchema>;

export type ExtractionHistoryInput = z.infer<typeof extractionHistoryInputSchema>;

export type RevisionExportInput = z.infer<typeof revisionExportInputSchema>;

export type CurrentExtractionInput = z.infer<typeof currentExtractionInputSchema>;
