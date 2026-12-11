import { z } from 'zod';

import { exportFormatSchema } from '../../api/exports.ts';
import { materialVersionIdSchema } from '../../api/ids.ts';

export const exportMaterialVersionInputSchema = z.object({
  id: materialVersionIdSchema,
  format: exportFormatSchema
});

export type ExportMaterialVersionInput = z.infer<typeof exportMaterialVersionInputSchema>;
