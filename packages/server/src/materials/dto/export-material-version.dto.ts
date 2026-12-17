import { z } from 'zod';

import { exportFormatSchema } from '#api/exports';
import { materialVersionIdSchema } from '#api/ids';

export const exportMaterialVersionInputSchema = z.object({
  id: materialVersionIdSchema,
  format: exportFormatSchema
});

export type ExportMaterialVersionInput = z.infer<typeof exportMaterialVersionInputSchema>;
