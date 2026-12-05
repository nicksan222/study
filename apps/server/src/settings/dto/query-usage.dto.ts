import { z } from 'zod';

export const usageQuerySchema = z.object({
  days: z.literal([1, 7, 30, 90]),
  provider: z.string().optional()
});

export type UsageQuery = z.infer<typeof usageQuerySchema>;
