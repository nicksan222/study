/** Exact readable content inputs shared by captures and learning artifacts. */
import { z } from 'zod';

import { blockIdSchema, documentSchema } from '../sources/entities/document.entity.ts';
import { contentSnapshotIdSchema, pageVersionIdSchema, sourceIdSchema } from './ids.ts';

export const documentInputSchema = z.union([
  z.object({ kind: z.literal('page'), versionId: pageVersionIdSchema }),
  z.object({
    kind: z.literal('source'),
    sourceId: sourceIdSchema,
    revision: z.bigint().positive(),
    snapshotId: contentSnapshotIdSchema
  })
]);

export const noteStudyInputSchema = z.object({ kind: z.literal('note'), contextId: z.uuid() });

export const contentInputSchema = z.union([documentInputSchema, noteStudyInputSchema]);

export type ContentInput = z.infer<typeof contentInputSchema>;

export function contentInputKey(input: ContentInput): string {
  switch (input.kind) {
    case 'page':
      return `page:${input.versionId}`;
    case 'source':
      return `source:${input.sourceId}:${input.revision}:${input.snapshotId}`;
    case 'note':
      return `note:${input.contextId}`;
  }
}

export const contentRangeSchema = z
  .object({ blockId: blockIdSchema, start: z.int().min(0), end: z.int().min(0) })
  .refine((range) => range.end >= range.start);

export const resolvedContentInputSchema = z.object({
  input: contentInputSchema,
  snapshotId: contentSnapshotIdSchema.nullable(),
  name: z.string(),
  document: documentSchema
});

export type ResolvedContentInput = z.infer<typeof resolvedContentInputSchema>;
