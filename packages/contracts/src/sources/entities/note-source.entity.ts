import { z } from 'zod';

import { contentSnapshotIdSchema, noteIdSchema, sourceIdSchema } from '../../ids.ts';
import { sourceKindSchema } from '../sniff.ts';

export const sourceLinkSchema = z.object({ noteId: noteIdSchema, sourceId: sourceIdSchema });

export type SourceLink = z.infer<typeof sourceLinkSchema>;

export const noteSourceSchema = z.object({
  id: sourceIdSchema,
  position: z.bigint(),
  name: z.string(),
  kind: sourceKindSchema,
  revision: z.bigint(),
  snapshotId: contentSnapshotIdSchema.nullable(),
  pending: z.boolean()
});

export type NoteSource = z.infer<typeof noteSourceSchema>;
