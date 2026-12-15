import { z } from 'zod';

import {
  materialIdSchema,
  materialVersionIdSchema,
  noteIdSchema,
  projectIdSchema
} from '../../api/ids.ts';
import { contentInputSchema } from '../../api/inputs.ts';
import { materialCitationSchema } from '../entities/material-citation.entity.ts';
import {
  materialContentInputSchema,
  materialTitleSchema
} from '../entities/material-content.entity.ts';
import { materialOperationSchema } from '../entities/material.entity.ts';
import { CreateMaterialValidation } from './create-material.validation.ts';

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
  .refine(CreateMaterialValidation.uniqueLinks);

export const createMaterialInputSchema = z
  .object({
    ...materialVersionShape,
    projectId: projectIdSchema.optional(),
    noteId: noteIdSchema.optional(),
    title: materialTitleSchema
  })
  .refine(CreateMaterialValidation.uniqueLinks);

export const createInputSchema = createMaterialInputSchema;

export type CreateMaterialInput = z.infer<typeof createInputSchema>;

const createVersionInputSchema = z.object({
  ...materialVersionShape,
  materialId: materialIdSchema
});

export type CreateMaterialVersionInput = z.infer<typeof createVersionInputSchema>;

const attachInputSchema = z.object({ noteId: noteIdSchema, materialId: materialIdSchema });

export type AttachMaterialInput = z.infer<typeof attachInputSchema>;

const setCitationsInputSchema = z.object({
  id: materialVersionIdSchema,
  citations: z.array(materialCitationSchema).max(10000)
});

export type SetMaterialCitationsInput = z.infer<typeof setCitationsInputSchema>;
