import { z } from 'zod';

const syncProviderStatusSchema = z.object({
  id: z.string(),
  /** This build has the provider's app registration; without it the provider cannot connect. */
  configured: z.boolean(),
  connected: z.boolean(),
  account: z.string().nullable(),
  /** Milliseconds since the epoch of the last transfer both sides agreed on. */
  lastSyncedAt: z.number().nullable(),
  /** Both sides changed since they last agreed; syncing transfers nothing until resolved. */
  conflict: z.boolean()
});

export type SyncProviderStatus = z.infer<typeof syncProviderStatusSchema>;

export const syncStatusSchema = z.object({
  /** A pulled library is staged and replaces this one at the next start. */
  restartRequired: z.boolean(),
  providers: z.array(syncProviderStatusSchema)
});

export type SyncStatus = z.infer<typeof syncStatusSchema>;

export const syncConnectAttemptSchema = z.object({
  url: z.url({ protocol: /^https?$/ }),
  attemptId: z.uuid()
});

export type SyncConnectAttempt = z.infer<typeof syncConnectAttemptSchema>;

/**
 * `pulled` means the remote copy is staged and applies at the next start; `conflict` means both
 * sides changed and nothing was transferred.
 */
export const syncOutcomeSchema = z.object({
  outcome: z.enum(['pushed', 'pulled', 'nothing', 'conflict'])
});

export type SyncOutcome = z.infer<typeof syncOutcomeSchema>;
