import { z } from 'zod';

export const sourcePreviewSchema = z.union([
  z.object({
    kind: z.literal('unavailable'),
    reason: z.enum(['size', 'invalid', 'unsupported'])
  }),
  z.object({
    kind: z.literal('table'),
    columns: z.int(),
    rows: z.array(z.array(z.string())),
    limited: z.boolean()
  })
]);

export type SourcePreview = z.infer<typeof sourcePreviewSchema>;
