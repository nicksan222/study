import { z } from 'zod';

import { projectIdSchema, sourceIdSchema } from '../../api/ids.ts';
import { binaryBytesSchema } from '../../api/wire.ts';
import { sourceKindSchema, sourceOriginSchema } from '../support/sniff.shared.ts';

export const sourceSchema = z.object({
  id: sourceIdSchema,
  name: z.string(),
  kind: sourceKindSchema,
  mime: z.string(),
  origin: sourceOriginSchema,
  projectId: projectIdSchema.nullable(),
  projectName: z.string().nullable(),
  sizeBytes: z.bigint(),
  sha256: binaryBytesSchema,
  uri: z.string().nullable(),
  createdAt: z.bigint()
});

export type Source = z.infer<typeof sourceSchema>;

export const sourcePageSchema = z.object({
  items: z.array(sourceSchema),
  next: sourceIdSchema.nullable()
});

export type SourcePage = z.infer<typeof sourcePageSchema>;

export const sourceExportSchema = z.object({
  source: sourceSchema,
  bytes: binaryBytesSchema
});

export type SourceExport = z.infer<typeof sourceExportSchema>;

export const sourceDeletionPreviewSchema = z.object({
  sourceId: sourceIdSchema,
  name: z.string(),
  revisionCount: z.bigint(),
  extractionCount: z.bigint(),
  blockedBy: z.array(z.enum(['exact_inputs', 'image_assets'])),
  retainedCopies: z.literal('authored_outputs_and_raw_note_records')
});

export type SourceDeletionPreview = z.infer<typeof sourceDeletionPreviewSchema>;
