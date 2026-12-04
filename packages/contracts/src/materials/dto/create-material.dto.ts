import { z } from 'zod';

import {
  materialIdSchema,
  materialVersionIdSchema,
  noteIdSchema,
  projectIdSchema
} from '../../ids.ts';
import { contentInputKey, contentInputSchema } from '../../inputs.ts';
import type { ContentInput } from '../../inputs.ts';
import { materialCitationSchema } from '../entities/material-citation.entity.ts';
import {
  materialContentInputSchema,
  materialTitleSchema
} from '../entities/material-content.entity.ts';
import { materialOperationSchema } from '../entities/material.entity.ts';

const uniqueMaterialLinks = (links: {
  inputs?: readonly ContentInput[];
  parents?: readonly bigint[];
}) =>
  (links.inputs === undefined ||
    new Set(links.inputs.map(contentInputKey)).size === links.inputs.length) &&
  (links.parents === undefined || new Set(links.parents).size === links.parents.length);

const materialVersionShape = {
  inputs: z.array(contentInputSchema).max(1000).optional(),
  parents: z.array(materialVersionIdSchema).max(1000).optional(),
  content: materialContentInputSchema,
  operation: materialOperationSchema.optional(),
  language: z.string().trim().min(1).max(64).nullable().optional(),
  publish: z.boolean().optional()
};

export const createMaterialVersionInputSchema = z
  .object(materialVersionShape)
  .refine(uniqueMaterialLinks);

export const createMaterialInputSchema = z
  .object({
    ...materialVersionShape,
    projectId: projectIdSchema.optional(),
    noteId: noteIdSchema.optional(),
    title: materialTitleSchema
  })
  .refine(uniqueMaterialLinks);

export const createInputSchema = createMaterialInputSchema;

export type CreateMaterialInput = z.infer<typeof createInputSchema>;

export const createVersionInputSchema = z.object({
  ...materialVersionShape,
  materialId: materialIdSchema
});

export type CreateMaterialVersionInput = z.infer<typeof createVersionInputSchema>;

export const attachInputSchema = z.object({ noteId: noteIdSchema, materialId: materialIdSchema });

export type AttachMaterialInput = z.infer<typeof attachInputSchema>;

export const setCitationsInputSchema = z.object({
  id: materialVersionIdSchema,
  citations: z.array(materialCitationSchema).max(10000)
});

export type SetMaterialCitationsInput = z.infer<typeof setCitationsInputSchema>;
