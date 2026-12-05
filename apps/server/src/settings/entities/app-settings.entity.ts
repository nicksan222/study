import { z } from 'zod';

export const Language = {
  ENGLISH: 1,
  ITALIAN: 2
} as const;

export type Language = (typeof Language)[keyof typeof Language];

export const Appearance = {
  LIGHT: 1,
  DARK: 2,
  SYSTEM: 3
} as const;

export type Appearance = (typeof Appearance)[keyof typeof Appearance];

export const appSettingsSchema = z.object({
  language: z.literal([1, 2]),
  appearance: z.literal([1, 2, 3]),
  zoomPercent: z.int().min(50).max(200),
  onboarded: z.boolean()
});

export type AppSettings = z.infer<typeof appSettingsSchema>;
