import { z } from 'zod';

import { errorKindSchema } from '../../errors.ts';
import { materialVersionIdSchema, projectIdSchema } from '../../ids.ts';
import { contentInputSchema, contentRangeSchema } from '../../inputs.ts';
import { citationMarkerSchema } from './material-citation.entity.ts';
import {
  materialContentInputSchema,
  materialFlashcardsContentInputSchema,
  materialQuizContentInputSchema,
  materialTitleSchema
} from './material-content.entity.ts';

export const materialGenerationKindSchema = z.enum(['flashcards', 'quiz']);

export const quizGenerationConfigSchema = z.object({
  questionCount: z.int().min(1).max(10),
  choiceCount: z.int().min(2).max(6),
  questionKind: z.enum([
    'ordering',
    'mixed',
    'choice',
    'open',
    'fill_blank',
    'matching',
    'true_false'
  ]),
  difficulty: z.enum(['easy', 'balanced', 'challenging'])
});

export type QuizGenerationConfig = z.infer<typeof quizGenerationConfigSchema>;

const generationInputsSchema = z.array(contentInputSchema).min(1).max(20);

const generationInstructionSchema = z.string().trim().min(1).max(100000);

const generationScopeIdSchema = z.string().min(1);

const questionSpecSchema = z.object({ count: z.literal(1), kind: z.enum(['choice', 'open']) });

/** Fields of a generation request, shared by requests, accepted generations and snapshots. */
export const materialGenerationShape = {
  projectId: projectIdSchema.optional(),
  title: materialTitleSchema,
  autoTitle: z.boolean().optional(),
  kind: materialGenerationKindSchema,
  inputs: generationInputsSchema,
  instruction: generationInstructionSchema.optional(),
  scopeId: generationScopeIdSchema.optional(),
  questionSpec: questionSpecSchema.optional(),
  quizConfig: quizGenerationConfigSchema.optional()
};

export const materialGenerationPayloadSchema = z.object({
  inputs: generationInputsSchema,
  title: materialTitleSchema,
  autoTitle: z.boolean().optional(),
  kind: materialGenerationKindSchema,
  instruction: generationInstructionSchema.optional(),
  scopeId: generationScopeIdSchema.optional(),
  questionSpec: questionSpecSchema.optional(),
  quizConfig: quizGenerationConfigSchema.optional()
});

export type MaterialGenerationPayload = z.infer<typeof materialGenerationPayloadSchema>;

export const materialGenerationSchema = z.object({
  id: z.string().min(1),
  ...materialGenerationShape
});

export type MaterialGeneration = z.infer<typeof materialGenerationSchema>;

export const materialGenerationSnapshotSchema = z.object({
  ...materialGenerationSchema.shape,
  cancelled: z.boolean(),
  errorKind: errorKindSchema.nullable(),
  resultVersionId: materialVersionIdSchema.nullable()
});

export type MaterialGenerationSnapshot = z.infer<typeof materialGenerationSnapshotSchema>;

export const titledQuizGenerationOutputSchema = z.object({
  title: materialTitleSchema,
  content: materialQuizContentInputSchema
});

export const titledFlashcardsGenerationOutputSchema = z.object({
  title: materialTitleSchema,
  content: materialFlashcardsContentInputSchema
});

export const materialGenerationPublicationSchema = z.object({
  generationEventId: z.string().min(1).optional(),
  requestId: z.string().min(1),
  title: materialTitleSchema.optional(),
  content: materialContentInputSchema,
  citations: z.array(
    z.object({
      marker: citationMarkerSchema,
      input: contentInputSchema,
      blockOrdinal: z.int().min(0),
      target: contentRangeSchema.optional(),
      quote: z.string().min(1)
    })
  ),
  language: z.string().trim().min(1).max(64).nullable().optional()
});

export type MaterialGenerationPublication = z.infer<typeof materialGenerationPublicationSchema>;
