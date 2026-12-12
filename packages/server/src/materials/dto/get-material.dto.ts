import { z } from 'zod';

import type { contentCountInputSchema } from '../../api/content-count.ts';
import {
  materialIdSchema,
  materialVersionIdSchema,
  noteIdSchema,
  projectIdSchema
} from '../../api/ids.ts';
import { citationMarkerSchema } from '../entities/material-citation.entity.ts';

const limit = z.int().min(1).max(100).default(30);

export const materialInputSchema = z.object({ id: materialIdSchema });

export type MaterialInput = z.infer<typeof materialInputSchema>;

export const materialVersionInputSchema = z.object({ id: materialVersionIdSchema });

export type MaterialVersionInput = z.infer<typeof materialVersionInputSchema>;

export const materialsInputSchema = z.object({
  limit,
  cursor: materialIdSchema.optional(),
  projectId: projectIdSchema.optional(),
  noteId: noteIdSchema.optional(),
  archived: z.boolean().default(false)
});

export type MaterialsInput = z.infer<typeof materialsInputSchema>;

export type MaterialCountInput = z.infer<typeof contentCountInputSchema>;

export const materialVersionsInputSchema = z.object({
  limit,
  cursor: materialVersionIdSchema.optional(),
  materialId: materialIdSchema
});

export type MaterialVersionsInput = z.infer<typeof materialVersionsInputSchema>;

const citationsInputSchema = z.object({
  id: materialVersionIdSchema,
  limit,
  cursor: citationMarkerSchema.optional()
});

export type MaterialCitationsInput = z.infer<typeof citationsInputSchema>;
