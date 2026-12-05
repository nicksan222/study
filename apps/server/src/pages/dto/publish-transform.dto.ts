import { z } from 'zod';

import { transformReportSchema } from '../entities/page-transform.entity.ts';
import { authoredContentSchema, citationSchema } from '../entities/page.entity.ts';
import { transformKeySchema } from './transform-page.dto.ts';

export const transformPublicationSchema = transformKeySchema.extend({
  generationEventId: z.string(),
  document: authoredContentSchema,
  report: transformReportSchema,
  citations: z.array(citationSchema),
  language: z.string().optional()
});

export type TransformPublication = z.infer<typeof transformPublicationSchema>;
