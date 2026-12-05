import { z } from 'zod';

import { blockIdSchema } from '../sources/entities/document.entity.ts';

export const exportFormatSchema = z.enum(['markdown', 'html', 'aid_json', 'csv']);

export const exportOmissionSchema = z.object({
  code: z.enum([
    'image_not_embedded',
    'unsafe_link',
    'math_not_rendered',
    'metadata_sidecar',
    'csv_structure',
    'source_fidelity'
  ]),
  blockId: blockIdSchema.optional()
});

export const MAX_EXPORT_BYTES = 8 * 1024 * 1024;
