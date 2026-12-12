import { z } from 'zod';

import { errorKindSchema } from '../../api/errors.ts';
import { noteIdSchema, pageVersionIdSchema } from '../../api/ids.ts';
import { runSelectionContextSchema } from '../../notes/entities/note-context.entity.ts';
import { blockIdSchema } from '../../sources/entities/document.entity.ts';
import {
  mergeRequestSchema,
  studyNotesRequestSchema,
  transformRequestSchema
} from '../dto/transform-page.dto.ts';

export const transformReportSchema = z.object({
  notes: z
    .array(
      z.object({
        kind: z.enum([
          'addition',
          'omission',
          'conflict',
          'uncertainty',
          'correction_proposal',
          'limit'
        ]),
        explanation: z.string().trim().min(1).max(4000),
        blockIds: z.array(blockIdSchema).max(200)
      })
    )
    .min(1)
    .max(200)
});

export type TransformReport = z.infer<typeof transformReportSchema>;

/** Note captures and standalone page captures share the generation contract. */
const pageTransformContextSchema = runSelectionContextSchema.extend({
  noteId: noteIdSchema.nullable()
});

export type PageTransformContext = z.infer<typeof pageTransformContextSchema>;

export const storedTransformRequestSchema = transformRequestSchema.extend({
  merge: mergeRequestSchema.optional(),
  studyNotes: studyNotesRequestSchema.optional()
});

export type StoredTransformRequest = z.infer<typeof storedTransformRequestSchema>;

export const transformSnapshotSchema = z.object({
  id: z.string(),
  ...storedTransformRequestSchema.shape,
  noteId: noteIdSchema.nullable(),
  eventId: z.string(),
  instruction: z.string(),
  cancelled: z.boolean(),
  errorKind: errorKindSchema.nullable(),
  resultVersionId: pageVersionIdSchema.nullable(),
  report: transformReportSchema.nullable()
});

export type TransformSnapshot = z.infer<typeof transformSnapshotSchema>;
