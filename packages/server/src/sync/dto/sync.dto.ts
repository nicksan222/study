import { z } from 'zod';

import { signInCallbackUrlSchema } from '#auth/api';

import { SyncValidation } from './sync.validation.ts';

const syncProviderIdSchema = z.string().max(64).refine(SyncValidation.providerId);

export const syncProviderInputSchema = z.object({ provider: syncProviderIdSchema });

export const beginConnectInputSchema = z.object({
  provider: syncProviderIdSchema,
  /** The browser host's page that forwards the redirect; omitted, the server listens on loopback. */
  callbackUrl: signInCallbackUrlSchema.optional()
});

export const completeConnectInputSchema = z.object({ attemptId: z.uuid() });

export const cancelConnectInputSchema = z.object({ attemptId: z.uuid().optional() });

export type SyncProviderInput = z.infer<typeof syncProviderInputSchema>;

export type BeginConnectInput = z.infer<typeof beginConnectInputSchema>;

export type CompleteConnectInput = z.infer<typeof completeConnectInputSchema>;

export type CancelConnectInput = z.infer<typeof cancelConnectInputSchema>;
