import { z } from 'zod';

import { projectIdSchema, shortIdSchema, sourceIdSchema } from '#api/ids';

import { shortStyleSchema } from '../entities/short-style.entity.ts';
import {
  shortRequestIdSchema,
  shortRequestShape,
  shortSchema,
  shortTitleSchema
} from '../entities/short.entity.ts';

export const createShortsInputSchema = z.object(shortRequestShape);

export type CreateShortsInput = z.infer<typeof createShortsInputSchema>;

export const composeShortInputSchema = z.object({
  title: shortTitleSchema,
  style: shortStyleSchema,
  projectId: shortRequestShape.projectId,
  inputs: shortRequestShape.inputs.optional(),
  /** Image sources that scenes refer to by number, counted from 1. */
  pictures: z.array(sourceIdSchema).max(50).optional(),
  /** Scenes as `guide` describes them. The pipe checks each against its preset. */
  scenes: z
    .array(z.looseObject({ scene: z.string(), say: z.string() }))
    .min(1)
    .max(60)
    .describe('The scenes in order, each with the fields the shorts guide lists for it.')
});

export type ComposeShortInput = z.infer<typeof composeShortInputSchema>;

export const shortsPageInputSchema = z.object({
  limit: z.int().min(1).max(100),
  before: shortIdSchema.optional(),
  requestId: shortRequestIdSchema.optional(),
  projectId: projectIdSchema.optional()
});

export type ShortsPageInput = z.infer<typeof shortsPageInputSchema>;

export const shortsPageSchema = z.object({
  items: z.array(shortSchema),
  next: shortIdSchema.nullable()
});

export type ShortsPage = z.infer<typeof shortsPageSchema>;

export const shortKeySchema = z.object({ id: shortIdSchema });

export type ShortKey = z.infer<typeof shortKeySchema>;

export const shortRequestKeySchema = z.object({ requestId: shortRequestIdSchema });

export type ShortRequestKey = z.infer<typeof shortRequestKeySchema>;

export const redrawShortInputSchema = z.object({ id: shortIdSchema, style: shortStyleSchema });

export type RedrawShortInput = z.infer<typeof redrawShortInputSchema>;
