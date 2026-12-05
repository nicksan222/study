import { z } from 'zod';

import { exportOmissionSchema, MAX_EXPORT_BYTES } from '../../api/exports.ts';
import { materialVersionIdSchema } from '../../api/ids.ts';
import { binaryBytesSchema } from '../../api/wire.ts';
import { materialCitationSchema } from './material-citation.entity.ts';
import { materialVersionDetailSchema } from './material.entity.ts';

export const learningExportFormatSchema = z.enum(['aid_json', 'csv']);

export const materialVersionFileSchema = z.object({
  versionId: materialVersionIdSchema,
  format: learningExportFormatSchema,
  filename: z.string(),
  mediaType: z.enum([
    'text/markdown; charset=utf-8',
    'text/html; charset=utf-8',
    'application/json',
    'text/csv; charset=utf-8'
  ]),
  bytes: binaryBytesSchema.refine((bytes) => bytes.length <= MAX_EXPORT_BYTES),
  omissions: z.array(exportOmissionSchema)
});

export type MaterialVersionFile = z.infer<typeof materialVersionFileSchema>;

/** JSON transport uses decimal strings for branded bigint identities. */
export const materialAidExportSchema = z.object({
  schemaVersion: z.literal(1),
  version: materialVersionDetailSchema,
  citations: z.array(materialCitationSchema)
});
