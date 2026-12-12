import { z } from 'zod';

export const exportFormatSchema = z.enum(['aid_json', 'csv']);

export const exportOmissionSchema = z.object({
  code: z.literal('csv_structure')
});

export const MAX_EXPORT_BYTES = 8 * 1024 * 1024;
