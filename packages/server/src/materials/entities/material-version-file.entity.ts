import { z } from 'zod';

import { exportFormatSchema, exportOmissionSchema } from '../../api/exports.ts';
import { materialVersionIdSchema } from '../../api/ids.ts';
import { binaryBytesSchema } from '../../api/wire.ts';
import { materialCitationSchema } from './material-citation.entity.ts';
import { MaterialVersionFileValidation } from './material-version-file.validation.ts';
import { materialVersionDetailSchema } from './material.entity.ts';

export const materialVersionFileSchema = z.object({
  versionId: materialVersionIdSchema,
  format: exportFormatSchema,
  filename: z.string(),
  mediaType: z.enum(['application/json', 'text/csv; charset=utf-8']),
  bytes: binaryBytesSchema.refine(MaterialVersionFileValidation.withinExportLimit),
  omissions: z.array(exportOmissionSchema)
});

export type MaterialVersionFile = z.infer<typeof materialVersionFileSchema>;

/** JSON transport uses decimal strings for branded bigint identities. */
export const materialAidExportSchema = z.object({
  schemaVersion: z.literal(1),
  version: materialVersionDetailSchema,
  citations: z.array(materialCitationSchema)
});
