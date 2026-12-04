import { z } from 'zod';

import { materialIdSchema, materialVersionIdSchema } from '../../ids.ts';
import { citationMarkerSchema, materialCitationSchema } from './material-citation.entity.ts';
import { materialSummarySchema, materialVersionSummarySchema } from './material.entity.ts';

export const materialPageSchema = z.object({
  items: z.array(materialSummarySchema),
  nextCursor: materialIdSchema.nullable()
});

export type MaterialPage = z.infer<typeof materialPageSchema>;

export const versionPageSchema = z.object({
  items: z.array(materialVersionSummarySchema),
  nextCursor: materialVersionIdSchema.nullable()
});

export type MaterialVersionPage = z.infer<typeof versionPageSchema>;

export const citationPageSchema = z.object({
  items: z.array(materialCitationSchema),
  nextCursor: citationMarkerSchema.nullable()
});

export type MaterialCitationPage = z.infer<typeof citationPageSchema>;
