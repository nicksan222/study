import { z } from 'zod';

export const voiceSettingsSchema = z.object({
  filterSilence: z.boolean(),
  denoise: z.boolean().optional(),
  chunkSeconds: z.literal([10, 20, 30]).optional()
});

export type VoiceSettings = z.infer<typeof voiceSettingsSchema>;

export const defaultVoiceSettings: VoiceSettings = { filterSilence: true };
