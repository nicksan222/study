import { z } from 'zod';

export const voiceModelSchema = z.object({
  id: z.string(),
  name: z.string(),
  languages: z.array(z.string()),
  languageDetection: z.literal('automatic')
});

export type VoiceModel = z.infer<typeof voiceModelSchema>;

export const voiceInstallationIdSchema = z.uuid({ version: 'v4' }).brand<'VoiceInstallationId'>();

export type VoiceInstallationId = z.infer<typeof voiceInstallationIdSchema>;

export const voiceStatusSchema = z.object({
  modelId: z.string(),
  models: z.array(voiceModelSchema),
  state: z.enum(['missing', 'downloading', 'ready']),
  installationId: voiceInstallationIdSchema.exactOptional(),
  downloadedBytes: z.number(),
  totalBytes: z.number()
});

export type VoiceStatus = z.infer<typeof voiceStatusSchema>;
