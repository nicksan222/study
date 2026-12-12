import { z } from 'zod';

const configurationWaitReasons = ['auth', 'config', 'model_unavailable'] as const;

export const configurationWaitReasonSchema = z.enum(configurationWaitReasons);

export type ConfigurationWaitReason = z.infer<typeof configurationWaitReasonSchema>;
