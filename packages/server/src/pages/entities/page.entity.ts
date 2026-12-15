/** Browser-safe authored identities, exact provenance and canonical anchored content. */
import { z } from 'zod';

import {
  contentSnapshotIdSchema,
  pageIdSchema,
  pageVersionIdSchema,
  projectIdSchema,
  sourceIdSchema,
  versionIdSchema
} from '../../api/ids.ts';
import {
  anchorSchema,
  blockIdSchema,
  documentSchema
} from '../../sources/entities/document.entity.ts';
import { PageValidation } from './page.validation.ts';

export const keySchema = z.string().min(1).max(200);

export const pageTitleSchema = z.string().trim().min(1).max(200);

export const authoredContentSchema = documentSchema.refine(PageValidation.hasBlocks);

export const exactInputSchema = z.union([
  z.object({ kind: z.literal('page'), versionId: pageVersionIdSchema }),
  z.object({
    kind: z.literal('source'),
    sourceId: sourceIdSchema,
    revision: z.bigint().gt(0n),
    snapshotId: contentSnapshotIdSchema.nullable()
  }),
  z.object({ kind: z.literal('message'), versionId: versionIdSchema })
]);

export type ExactPageInput = z.infer<typeof exactInputSchema>;

export const citationMarkerSchema = z.int().min(1).max(4294967295);

export const citationSchema = z.object({
  marker: citationMarkerSchema,
  input: exactInputSchema,
  anchor: anchorSchema,
  target: z.object({ blockId: blockIdSchema, start: z.int(), end: z.int() }).nullable(),
  quote: z.string().min(1)
});

export type PageCitation = z.infer<typeof citationSchema>;

export const versionSchema = z.object({
  id: pageVersionIdSchema,
  pageId: pageIdSchema,
  number: z.bigint(),
  status: z.enum(['draft', 'published']),
  operation: z.enum(['original', 'edit', 'summarize', 'translate', 'generate', 'restore']),
  creator: z.enum(['user', 'agent']),
  snapshotId: contentSnapshotIdSchema,
  instruction: z.string().nullable(),
  language: z.string().nullable(),
  createdAt: z.bigint(),
  publishedAt: z.bigint().nullable(),
  parents: z.array(pageVersionIdSchema),
  inputs: z.array(exactInputSchema),
  /** Computed read state; immutable input identities and citations remain unchanged. */
  unavailableInputs: z.array(exactInputSchema),
  citations: z.array(citationSchema),
  document: documentSchema
});

export type PageVersion = z.infer<typeof versionSchema>;

export const summarySchema = z.object({
  projectIds: z.array(projectIdSchema),
  id: pageIdSchema,
  title: z.string(),
  description: z.string().nullable(),
  createdAt: z.bigint(),
  updatedAt: z.bigint(),
  archivedAt: z.bigint().nullable(),
  headVersionId: pageVersionIdSchema.nullable(),
  /** Headings in the published head version, shown as the page's section count. */
  sections: z.number()
});

export type PageSummary = z.infer<typeof summarySchema>;

export const detailSchema = summarySchema.extend({ version: versionSchema.nullable() });

export type Page = z.infer<typeof detailSchema>;

export const pageListSchema = z.object({
  items: z.array(summarySchema),
  nextCursor: pageIdSchema.nullable()
});

export type PageList = z.infer<typeof pageListSchema>;

export const versionPageSchema = z.object({
  items: z.array(versionSchema),
  nextCursor: pageVersionIdSchema.nullable()
});

export type PageVersionPage = z.infer<typeof versionPageSchema>;
