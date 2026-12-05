import { z } from 'zod';

import { materialIdSchema, projectIdSchema } from '../../api/ids.ts';

export const studySummaryInputSchema = z.object({ projectId: projectIdSchema });

export type StudySummaryInput = z.infer<typeof studySummaryInputSchema>;

export const materialProgressInputSchema = z.object({
  materialIds: z.array(materialIdSchema).max(100)
});

export type MaterialProgressInput = z.infer<typeof materialProgressInputSchema>;
