import { z } from 'zod';

import { pageIdSchema, pageVersionIdSchema } from '../../ids.ts';
import {
  authoredContentSchema,
  citationSchema,
  exactInputSchema,
  keySchema
} from '../entities/page.entity.ts';
import { generatedInstructionSchema, generatedOperationSchema } from './create-page.dto.ts';

export const saveSchema = z.object({
  pageId: pageIdSchema,
  expectedVersionId: pageVersionIdSchema,
  key: keySchema,
  document: authoredContentSchema
});

export const restoreSchema = z.object({
  pageId: pageIdSchema,
  expectedVersionId: pageVersionIdSchema,
  restoreVersionId: pageVersionIdSchema,
  key: keySchema
});

export const publishSchema = z.object({
  requestId: keySchema,
  pageId: pageIdSchema,
  expectedVersionId: pageVersionIdSchema,
  key: keySchema,
  document: authoredContentSchema,
  inputs: z.array(exactInputSchema),
  citations: z.array(citationSchema),
  operation: generatedOperationSchema,
  instruction: generatedInstructionSchema,
  language: z.string().nullable()
});

export type SavePageInput = z.infer<typeof saveSchema>;

export type RestorePageInput = z.infer<typeof restoreSchema>;

export type PublishPageInput = z.infer<typeof publishSchema>;
