import { z } from 'zod';

import {
  materialIdSchema,
  materialVersionIdSchema,
  pageIdSchema,
  quizQuestionIdSchema,
  sourceIdSchema
} from '../../ids.ts';
import { materialKindSchema } from '../../materials/entities/material.entity.ts';
import { noteSearchTargetSchema, projectSearchTargetSchema } from '../../search/targets.ts';
import { anchorSchema } from '../../sources/entities/document.entity.ts';
import { sourceKinds } from '../../sources/sniff.ts';

export const searchKindSchema = z.enum([
  'project',
  'note',
  'message',
  'source',
  'passage',
  'material',
  'page',
  'question'
]);

export type SearchKind = z.infer<typeof searchKindSchema>;

const materialSearchTargetSchema = z.object({
  type: z.literal('material'),
  materialId: materialIdSchema,
  versionId: materialVersionIdSchema,
  materialKind: materialKindSchema
});

export const searchTargetSchema = z.union([
  projectSearchTargetSchema,
  noteSearchTargetSchema,
  z.object({ type: z.literal('page'), pageId: pageIdSchema }),
  materialSearchTargetSchema,
  z.object({
    type: z.literal('question'),
    materialId: materialIdSchema,
    versionId: materialVersionIdSchema,
    questionId: quizQuestionIdSchema
  }),
  z.object({
    type: z.literal('source'),
    sourceId: sourceIdSchema,
    anchor: anchorSchema.optional()
  })
]);

export type SearchTarget = z.infer<typeof searchTargetSchema>;

export const searchHitSchema = z.object({
  kind: z.enum(['project', 'note', 'message', 'source', 'material', 'page', 'question']),
  title: z.string(),
  at: z.bigint(),
  context: z.string().optional(),
  excerpt: z.string().optional(),
  fileKind: z.enum(sourceKinds).optional(),
  target: searchTargetSchema
});

export type SearchHit = z.infer<typeof searchHitSchema>;

export const searchResultSchema = z.object({ hits: z.array(searchHitSchema) });

export type SearchResult = z.infer<typeof searchResultSchema>;
