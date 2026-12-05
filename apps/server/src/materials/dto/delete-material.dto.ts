import { z } from 'zod';

import { materialIdSchema } from '../../api/ids.ts';

export const materialDeletionKeySchema = z.object({ materialId: materialIdSchema });

export const requestMaterialDeletionSchema = z.object({
  materialId: materialIdSchema,
  token: z.string()
});

export type RequestMaterialDeletion = z.infer<typeof requestMaterialDeletionSchema>;
