import { z } from 'zod';

export const appearancePreferencesSchema = z.object({
  contrast: z.int().min(75).max(150),
  glassOpacity: z.int().min(40).max(100),
  animationDurationMs: z.int().min(0).max(400),
  noteWidth: z.enum(['comfortable', 'wide', 'full']),
  noteEditorDock: z.enum(['side', 'bottom'])
});

export type AppearancePreferences = z.infer<typeof appearancePreferencesSchema>;

export const defaultAppearancePreferences: AppearancePreferences = {
  contrast: 100,
  glassOpacity: 80,
  animationDurationMs: 150,
  noteWidth: 'comfortable',
  noteEditorDock: 'side'
};
