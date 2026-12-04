import { z } from 'zod';

import {
  contentSnapshotIdSchema,
  noteIdSchema,
  projectIdSchema,
  sourceIdSchema
} from '../../ids.ts';
import {
  authoredContentSchema,
  citationSchema,
  exactInputSchema,
  keySchema,
  pageTitleSchema
} from '../entities/page.entity.ts';

export const authoredPageInputLimit = 1000;

const authoredInputsSchema = z.array(exactInputSchema).max(authoredPageInputLimit);

const authoredCitationsSchema = z.array(citationSchema).max(10000);

export const generatedOperationSchema = z.enum(['summarize', 'translate', 'generate']);

export const generatedInstructionSchema = z.string().min(1).max(100000);

export const createSchema = z.object({
  createKey: keySchema,
  title: pageTitleSchema,
  document: authoredContentSchema,
  inputs: authoredInputsSchema,
  citations: authoredCitationsSchema,
  projectId: projectIdSchema.optional(),
  noteId: noteIdSchema.optional()
});

/** Publication of an independent generated output has no expected authored base. */
export const createGeneratedSchema = z.object({
  requestId: keySchema,
  title: pageTitleSchema,
  document: authoredContentSchema,
  inputs: authoredInputsSchema,
  citations: authoredCitationsSchema,
  operation: generatedOperationSchema,
  instruction: generatedInstructionSchema,
  language: z.string().nullable(),
  projectId: projectIdSchema.optional(),
  noteId: noteIdSchema.optional()
});

export const sourceCopySchema = z.object({
  createKey: keySchema,
  title: pageTitleSchema,
  sourceId: sourceIdSchema,
  revision: z.bigint(),
  snapshotId: contentSnapshotIdSchema,
  projectId: projectIdSchema.optional(),
  noteId: noteIdSchema.optional()
});

export type CreatePageInput = z.infer<typeof createSchema>;

export type CreateGeneratedPageInput = z.infer<typeof createGeneratedSchema>;

export type SourceCopyInput = z.infer<typeof sourceCopySchema>;
