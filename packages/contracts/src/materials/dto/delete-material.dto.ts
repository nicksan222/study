import { z } from 'zod';

import { materialIdSchema } from '../../ids.ts';

export const materialDeletionKeySchema = z.object({ materialId: materialIdSchema });

export type MaterialDeletionKey = z.infer<typeof materialDeletionKeySchema>;

export const requestMaterialDeletionSchema = z.object({
  materialId: materialIdSchema,
  token: z.string()
});

export type RequestMaterialDeletion = z.infer<typeof requestMaterialDeletionSchema>;
