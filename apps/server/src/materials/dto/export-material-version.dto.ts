import { z } from 'zod';

import { materialVersionIdSchema } from '../../api/ids.ts';
import { learningExportFormatSchema } from '../entities/material-version-file.entity.ts';

export const exportMaterialVersionInputSchema = z.object({
  id: materialVersionIdSchema,
  format: learningExportFormatSchema
});

export type ExportMaterialVersionInput = z.infer<typeof exportMaterialVersionInputSchema>;
