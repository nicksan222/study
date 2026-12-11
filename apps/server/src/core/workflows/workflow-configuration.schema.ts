import { z } from 'zod';

export const revisionSchema = z.object({
  generation: z.string(),
  auth: z.string().regex(/^\d+$/),
  settings: z.string().regex(/^\d+$/)
});
