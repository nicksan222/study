import { z } from 'zod';

import {
  materialCardIdSchema,
  materialIdSchema,
  materialVersionIdSchema,
  projectIdSchema,
  quizChoiceIdSchema,
  quizOrderingItemIdSchema,
  quizQuestionIdSchema
} from '../../ids.ts';
import { contentInputSchema } from '../../inputs.ts';
import { matchingPairsSchema } from './matching-pair.entity.ts';

export const materialKindSchema = z.enum(['quiz', 'flashcards']);

export type MaterialKind = z.infer<typeof materialKindSchema>;

export const materialOperationSchema = z.enum(['original', 'edit', 'generate']);

export const materialStatusSchema = z.enum(['draft', 'published']);

export const materialCreatorSchema = z.enum(['user', 'agent']);

const questionShape = { id: quizQuestionIdSchema, prompt: z.string(), explanation: z.string() };

const choiceDetailsSchema = z.array(
  z.object({ id: quizChoiceIdSchema, text: z.string(), isCorrect: z.boolean() })
);

const quizContentDetailSchema = z.object({
  kind: z.literal('quiz'),
  questions: z.array(
    z.discriminatedUnion('kind', [
      z.object({
        ...questionShape,
        kind: z.literal('ordering'),
        items: z.array(z.object({ id: quizOrderingItemIdSchema, text: z.string() }))
      }),
      z.object({ ...questionShape, kind: z.literal('matching'), pairs: matchingPairsSchema }),
      z.object({ ...questionShape, kind: z.literal('true_false'), choices: choiceDetailsSchema }),
      z.object({
        ...questionShape,
        kind: z.literal('single_choice'),
        choices: choiceDetailsSchema
      }),
      z.object({
        ...questionShape,
        kind: z.literal('multiple_choice'),
        choices: choiceDetailsSchema
      }),
      z.object({ ...questionShape, kind: z.literal('open'), referenceAnswer: z.string() }),
      z.object({ ...questionShape, kind: z.literal('fill_blank'), referenceAnswer: z.string() })
    ])
  )
});

const flashcardContentDetailSchema = z.object({
  kind: z.literal('flashcards'),
  cards: z.array(z.object({ cardId: materialCardIdSchema, front: z.string(), back: z.string() }))
});

export const materialVersionSummarySchema = z.object({
  availability: z.enum(['available', 'unavailable']).optional(),
  id: materialVersionIdSchema,
  material_id: materialIdSchema,
  kind: materialKindSchema,
  number: z.bigint(),
  status: materialStatusSchema,
  operation: materialOperationSchema,
  creator: materialCreatorSchema,
  instruction: z.string().nullable(),
  language: z.string().nullable(),
  created_at: z.bigint(),
  published_at: z.bigint().nullable()
});

export type MaterialVersionSummary = z.infer<typeof materialVersionSummarySchema>;

const materialVersionBaseShape = {
  id: materialVersionIdSchema,
  material_id: materialIdSchema,
  number: z.bigint(),
  operation: materialOperationSchema,
  creator: materialCreatorSchema,
  instruction: z.string().nullable(),
  language: z.string().nullable(),
  created_at: z.bigint(),
  inputs: z.array(contentInputSchema),
  parents: z.array(materialVersionIdSchema)
};

const materialVersionDetailFor = <
  Status extends z.ZodType<'draft' | 'published'>,
  PublishedAt extends z.ZodType<bigint | null>
>(
  status: Status,
  publishedAt: PublishedAt
) =>
  z.discriminatedUnion('kind', [
    z.object({
      ...materialVersionBaseShape,
      status,
      published_at: publishedAt,
      kind: z.literal('quiz'),
      content: quizContentDetailSchema
    }),
    z.object({
      ...materialVersionBaseShape,
      status,
      published_at: publishedAt,
      kind: z.literal('flashcards'),
      content: flashcardContentDetailSchema
    })
  ]);

export const materialVersionDetailSchema = materialVersionDetailFor(
  materialStatusSchema,
  z.bigint().nullable()
);

export type MaterialVersionDetailDto = z.infer<typeof materialVersionDetailSchema>;

const publishedMaterialVersionDetailSchema = materialVersionDetailFor(
  z.literal('published'),
  z.bigint()
);

const draftMaterialVersionDetailSchema = materialVersionDetailFor(z.literal('draft'), z.null());

const materialShape = {
  description: z.string().max(240).nullable().optional(),
  projectIds: z.array(projectIdSchema),
  id: materialIdSchema,
  kind: materialKindSchema,
  title: z.string(),
  created_at: z.bigint(),
  updated_at: z.bigint(),
  archived_at: z.bigint().nullable()
};

export const materialSummarySchema = z.object({
  ...materialShape,
  version: materialVersionSummarySchema,
  latestPublishedVersion: materialVersionSummarySchema.nullable(),
  latestDraftVersion: materialVersionSummarySchema.nullable()
});

export type MaterialSummaryDto = z.infer<typeof materialSummarySchema>;

export const materialDetailSchema = z.object({
  ...materialShape,
  version: materialVersionDetailSchema,
  latestPublishedVersion: publishedMaterialVersionDetailSchema.nullable(),
  latestDraftVersion: draftMaterialVersionDetailSchema.nullable()
});

export type MaterialDetailDto = z.infer<typeof materialDetailSchema>;
