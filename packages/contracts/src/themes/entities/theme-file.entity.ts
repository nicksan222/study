import { z } from 'zod';

import { themeColorKeys } from '../keys.ts';

/** A trimmed colour value; `@study/theme` additionally requires one context-free CSS color. */
const cssColor = z.string().trim().max(128);

const colorsSchema = z.partialRecord(z.enum(themeColorKeys), cssColor.optional());

function printableName(name: string) {
  for (const character of name) {
    const code = character.charCodeAt(0);

    if (code < 32 || code === 127) return false;
  }

  return name.trim() !== '';
}

const themeName = z.string().max(128).refine(printableName).trim();

/** Portable, versioned theme file. Omitted roles use the application palette. */
export const themeFileSchema = z.object({
  version: z.literal(1),
  id: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/),
  name: themeName,
  colors: colorsSchema.optional(),
  light: colorsSchema.optional(),
  dark: colorsSchema.optional()
});

export type ThemeFile = z.infer<typeof themeFileSchema>;

export const themeCatalogEntrySchema = themeFileSchema.extend({ builtin: z.boolean() });

export type ThemeCatalogEntry = z.infer<typeof themeCatalogEntrySchema>;
