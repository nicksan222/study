/** Payload shapes of retained annotation revisions and citation assessments, checked by backups. */
import { z } from 'zod';

import {
  contentSnapshotIdSchema,
  pageAnnotationIdSchema,
  pageIdSchema,
  pageVersionIdSchema
} from '../../ids.ts';
import { blockIdSchema } from '../../sources/entities/document.entity.ts';
import { citationMarkerSchema, citationSchema, exactInputSchema } from './page.entity.ts';

const rangeSchema = z
  .object({
    versionId: pageVersionIdSchema,
    snapshotId: contentSnapshotIdSchema,
    blockId: blockIdSchema,
    start: z.int().min(0),
    end: z.int().min(0)
  })
  .refine((r) => r.end >= r.start);

const annotationTargetSchema = z.object({ pageId: pageIdSchema, range: rangeSchema });

const noteSchema = z.string().max(100000);

export const annotationSchema = z.object({
  id: pageAnnotationIdSchema,
  revision: z.bigint(),
  target: annotationTargetSchema,
  kind: z.enum(['highlight', 'note']),
  note: noteSchema,
  deleted: z.boolean(),
  operation: z.enum(['create', 'update', 'reanchor', 'delete'])
});

export type PageAnnotation = z.infer<typeof annotationSchema>;

export const assessmentSchema = z.object({
  claim: annotationTargetSchema,
  evidence: exactInputSchema,
  evidenceRange: z.object({ blockId: blockIdSchema, start: z.int(), end: z.int() }),
  marker: citationMarkerSchema,
  judgment: z.enum(['supports', 'contradicts', 'uncertain']),
  note: noteSchema,
  suppliedBy: z.literal('user'),
  independentVerification: z.literal(false),
  citation: citationSchema
});

export type PageAssessment = z.infer<typeof assessmentSchema>;
