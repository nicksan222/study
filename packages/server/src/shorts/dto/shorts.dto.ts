import { z } from 'zod';

import { projectIdSchema, shortIdSchema, sourceIdSchema } from '#api/ids';

import { shortStyleSchema } from '../entities/short-style.entity.ts';
import {
  shortRequestIdSchema,
  shortRequestShape,
  shortSchema,
  shortTitleSchema
} from '../entities/short.entity.ts';
import { ShortsValidation } from './shorts.validation.ts';

export const createShortsInputSchema = z.object(shortRequestShape);

export type CreateShortsInput = z.infer<typeof createShortsInputSchema>;

export const composeShortInputSchema = z.object({
  title: shortTitleSchema,
  style: shortStyleSchema,
  projectId: shortRequestShape.projectId,
  inputs: shortRequestShape.inputs.optional(),
  /** Image sources that scenes refer to by number, counted from 1. */
  pictures: z.array(sourceIdSchema).max(50).optional(),
  /** Scenes as `guide` describes them. `ShortsService.compose` checks each against its preset. */
  scenes: z
    .array(z.looseObject({ scene: z.string(), say: z.string() }))
    .min(1)
    .max(60)
    .describe('The scenes in order, each with the fields the shorts guide lists for it.')
});

export type ComposeShortInput = z.infer<typeof composeShortInputSchema>;

export const moreShortsInputSchema = z.object({
  projectId: projectIdSchema,
  /** What the request says while its shorts are written, in the student's language. */
  topic: shortRequestShape.topic
});

export type MoreShortsInput = z.infer<typeof moreShortsInputSchema>;

export const moreShortsSchema = z.object({
  /**
   * `underway` when the subject already waits for shorts, `failed` when an earlier request has to
   * be retried or discarded first, `nothing_to_read` when no source or page has text, and
   * `not_started` when the subject never had shorts, so nobody has chosen a style yet.
   */
  outcome: z.enum(['started', 'underway', 'failed', 'nothing_to_read', 'not_started'])
});

export type MoreShorts = z.infer<typeof moreShortsSchema>;

export const shortsStartInputSchema = z.object({ projectId: projectIdSchema });

export type ShortsStartInput = z.infer<typeof shortsStartInputSchema>;

export const shortsStartSchema = z.object({ id: shortIdSchema.nullable() });

export type ShortsStart = z.infer<typeof shortsStartSchema>;

export const shortsPageInputSchema = z
  .object({
    limit: z.int().min(1).max(100),
    order: z.enum(['newest', 'oldest']).optional().describe('Newest first unless it says oldest.'),
    before: shortIdSchema.optional().describe('Continues a newest first list behind this short.'),
    after: shortIdSchema.optional().describe('Continues an oldest first list behind this short.'),
    requestId: shortRequestIdSchema.optional(),
    projectId: projectIdSchema.optional()
  })
  .refine(ShortsValidation.cursorOfItsOrder, {
    message: 'A newest first list continues with before, an oldest first one with after'
  });

export type ShortsPageInput = z.infer<typeof shortsPageInputSchema>;

export const shortsPageSchema = z.object({
  items: z.array(shortSchema),
  next: shortIdSchema.nullable()
});

export const shortKeySchema = z.object({ id: shortIdSchema });

export type ShortKey = z.infer<typeof shortKeySchema>;

export const shortRequestKeySchema = z.object({ requestId: shortRequestIdSchema });

export type ShortRequestKey = z.infer<typeof shortRequestKeySchema>;

export const redrawShortInputSchema = z.object({ id: shortIdSchema, style: shortStyleSchema });

export type RedrawShortInput = z.infer<typeof redrawShortInputSchema>;
