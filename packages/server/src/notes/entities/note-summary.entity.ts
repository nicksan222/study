import { z } from 'zod';

import { noteIdSchema } from '#api/ids';

const noteSummarySchema = z.object({
  id: noteIdSchema,
  generatedPageCount: z.bigint(),
  running: z.boolean(),
  /** `waiting` work is paused until AI settings change, so the note isn't running. */
  activity: z.enum(['idle', 'generating', 'processing', 'answering', 'waiting']),
  excerpt: z.string().nullable()
});

export const noteSummariesSchema = z.object({ items: z.array(noteSummarySchema) });

export type NoteSummaries = z.infer<typeof noteSummariesSchema>;
