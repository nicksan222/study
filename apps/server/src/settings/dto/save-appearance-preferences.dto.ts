import type { z } from 'zod';

import { appearancePreferencesSchema } from '../entities/appearance-preferences.entity.ts';

export const appearancePreferencesPatchSchema = appearancePreferencesSchema.partial();

export type AppearancePreferencesPatch = z.infer<typeof appearancePreferencesPatchSchema>;
