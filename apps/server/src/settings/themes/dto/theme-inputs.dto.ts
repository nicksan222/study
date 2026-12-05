import { z } from 'zod';

export const themeIdInputSchema = z.object({ id: z.string() });

export const themeJsonInputSchema = z.object({ json: z.string() });

export const selectThemeInputSchema = z.object({ id: z.string().nullable() });

export type ThemeIdInput = z.infer<typeof themeIdInputSchema>;

export type ThemeJsonInput = z.infer<typeof themeJsonInputSchema>;

export type SelectThemeInput = z.infer<typeof selectThemeInputSchema>;
