import { z } from 'zod';

const voiceModelSchema = z.object({
  id: z.string(),
  name: z.string(),
  languages: z.array(z.string()),
  languageDetection: z.literal('automatic')
});

export type VoiceModel = z.infer<typeof voiceModelSchema>;

export const voiceInstallationIdSchema = z.uuid({ version: 'v4' }).brand<'VoiceInstallationId'>();

export type VoiceInstallationId = z.infer<typeof voiceInstallationIdSchema>;

/** How far the files of one speech model are from being usable. */
export const modelInstallationStatusSchema = z.object({
  state: z.enum(['missing', 'downloading', 'ready']),
  installationId: voiceInstallationIdSchema.exactOptional(),
  downloadedBytes: z.number(),
  totalBytes: z.number()
});

export type ModelInstallationStatus = z.infer<typeof modelInstallationStatusSchema>;

export const voiceStatusSchema = modelInstallationStatusSchema.extend({
  modelId: z.string(),
  models: z.array(voiceModelSchema)
});

export type VoiceStatus = z.infer<typeof voiceStatusSchema>;
