import { z } from 'zod';

import { SyncValidation } from './sync.validation.ts';

const syncProviderIdSchema = z.string().max(64).refine(SyncValidation.providerId);

export const syncProviderInputSchema = z.object({ provider: syncProviderIdSchema });

export const syncNowInputSchema = z.object({
  provider: syncProviderIdSchema,
  /**
   * Settles a conflict by replacing one side: `pull` replaces this library with the cloud copy,
   * `push` replaces the cloud copy with this library. Either still fails if another device moves
   * the cloud copy meanwhile.
   */
  resolve: z.enum(SyncValidation.resolutions).optional()
});

export const beginConnectInputSchema = z.object({ provider: syncProviderIdSchema });

export const completeConnectInputSchema = z.object({ attemptId: z.uuid() });

export const cancelConnectInputSchema = z.object({ attemptId: z.uuid().optional() });

export type SyncProviderInput = z.infer<typeof syncProviderInputSchema>;

export type SyncNowInput = z.infer<typeof syncNowInputSchema>;

export type BeginConnectInput = z.infer<typeof beginConnectInputSchema>;

export type CompleteConnectInput = z.infer<typeof completeConnectInputSchema>;

export type CancelConnectInput = z.infer<typeof cancelConnectInputSchema>;
