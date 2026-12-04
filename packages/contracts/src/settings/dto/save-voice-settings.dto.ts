import type { z } from 'zod';

import { voiceSettingsSchema } from '../entities/voice-settings.entity.ts';

export const voiceSettingsPatchSchema = voiceSettingsSchema.partial();

export type VoiceSettingsPatch = z.infer<typeof voiceSettingsPatchSchema>;
