import { z } from 'zod';

import { themeCatalogEntrySchema } from '../entities/theme-file.entity.ts';

export const themePageInputSchema = z.object({
  limit: z.int().min(1).max(100),
  before: z.string().optional()
});

export type ThemePageInput = z.infer<typeof themePageInputSchema>;

export const themePageSchema = z.object({
  items: z.array(themeCatalogEntrySchema),
  next: z.string().nullable()
});

export type ThemePage = z.infer<typeof themePageSchema>;
