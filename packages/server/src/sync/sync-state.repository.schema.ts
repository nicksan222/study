import { z } from 'zod';

const syncTokensSchema = z.object({
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
  /** Epoch milliseconds after which the access token is refreshed before use. */
  expiresAt: z.number()
});

export type SyncTokens = z.infer<typeof syncTokensSchema>;

/** One connected provider, kept beside the library and never inside it. */
export const syncStateSchema = z.object({
  account: z.string(),
  tokens: syncTokensSchema,
  /** The manifest this device and the remote last agreed on. */
  lastManifest: z.string().optional(),
  lastSyncedAt: z.number().optional(),
  /** Both sides changed since they last agreed; nothing is transferred until that is resolved. */
  conflict: z.boolean()
});

export type SyncState = z.infer<typeof syncStateSchema>;
