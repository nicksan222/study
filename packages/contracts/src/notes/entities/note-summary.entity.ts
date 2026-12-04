import { z } from 'zod';

import { noteIdSchema } from '../../ids.ts';

export const noteSummarySchema = z.object({
  id: noteIdSchema,
  generatedPageCount: z.bigint(),
  running: z.boolean(),
  activity: z.enum(['idle', 'generating', 'processing', 'answering']),
  excerpt: z.string().nullable()
});

export type NoteSummary = z.infer<typeof noteSummarySchema>;

export const noteSummariesSchema = z.object({ items: z.array(noteSummarySchema) });

export type NoteSummaries = z.infer<typeof noteSummariesSchema>;
