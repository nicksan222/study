import { z } from 'zod';

import { contentSnapshotIdSchema, sourceIdSchema } from '../../ids.ts';
import { documentSchema } from './document.entity.ts';

export const extractionRevisionSchema = z.bigint().gt(0n);

/** One immutable extraction of one original source revision. */
export const extractionKeySchema = z.object({
  sourceId: sourceIdSchema,
  revision: extractionRevisionSchema,
  snapshotId: contentSnapshotIdSchema
});

export type ExtractionKey = z.infer<typeof extractionKeySchema>;

export const extractionCursorSchema = z.object({
  revision: z.bigint(),
  snapshotId: contentSnapshotIdSchema
});

export type ExtractionCursor = z.infer<typeof extractionCursorSchema>;

export const extractionIdentitySchema = extractionKeySchema.extend({ createdAt: z.bigint() });

export type ExtractionIdentity = z.infer<typeof extractionIdentitySchema>;

export const extractionPageSchema = z.object({
  items: z.array(extractionIdentitySchema),
  next: extractionCursorSchema.nullable()
});

export type ExtractionPage = z.infer<typeof extractionPageSchema>;

export const exactExtractionSchema = extractionKeySchema.extend({
  name: z.string(),
  document: documentSchema
});

export type ExactExtraction = z.infer<typeof exactExtractionSchema>;

export const revisionExportSchema = z.object({
  sourceId: sourceIdSchema,
  revision: extractionRevisionSchema,
  name: z.string(),
  mime: z.string(),
  bytes: z.instanceof(Uint8Array)
});

export type RevisionExport = z.infer<typeof revisionExportSchema>;
