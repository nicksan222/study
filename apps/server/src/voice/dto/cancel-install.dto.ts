import { z } from 'zod';

import { voiceInstallationIdSchema } from '../entities/voice-status.entity.ts';

export const cancelInstallInputSchema = z.object({ installationId: voiceInstallationIdSchema });

export type CancelInstallInput = z.infer<typeof cancelInstallInputSchema>;
