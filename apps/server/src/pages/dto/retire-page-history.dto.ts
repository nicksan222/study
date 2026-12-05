import { z } from 'zod';

import { pageIdSchema, pageVersionIdSchema } from '../../api/ids.ts';

export const historySchema = z.object({
  pageId: pageIdSchema,
  versionId: pageVersionIdSchema.optional(),
  keepLatest: z.int().min(1).max(1000)
});

export const retireSchema = historySchema.extend({ token: z.string() });

export const deleteSchema = z.object({ pageId: pageIdSchema, token: z.string() });

export type PageHistoryInput = z.infer<typeof historySchema>;

export type RetirePageHistoryInput = z.infer<typeof retireSchema>;

export type DeletePageInput = z.infer<typeof deleteSchema>;
