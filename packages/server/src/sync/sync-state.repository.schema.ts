import { z } from 'zod';

import { backupIdSchema } from '#system/api';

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
  /**
   * The library's own image at that agreement when it differs from `lastManifest`: applying a
   * pulled copy leaves startup bookkeeping in it, such as the workflow wake-up for the new
   * revision generation, which is not an edit to send back.
   */
  lastLocal: z.string().optional(),
  /** The remote head's version at that agreement, where the provider reports one. */
  lastVersion: z.string().optional(),
  lastSyncedAt: z.number().optional(),
  /** Both sides changed since they last agreed; nothing is transferred until that is resolved. */
  conflict: z.boolean(),
  /**
   * A pulled copy staged as `restore`. Its manifest is agreed only once a start applies it; a
   * start that drops it leaves `lastManifest` as it was. `forced` keeps the replaced library's
   * recovery copy, since a forced pull discarded changes that were never synced.
   */
  pendingPull: z
    .object({
      manifest: z.string(),
      restore: backupIdSchema,
      forced: z.boolean(),
      at: z.number(),
      version: z.string().optional()
    })
    .optional(),
  /** A manifest a push was about to make the head; agreed if the head turns out to name it. */
  pendingPush: z.string().optional(),
  /** The provider refused the saved grant; syncing waits for the account to be connected again. */
  reconnect: z.boolean().optional()
});

export type SyncState = z.infer<typeof syncStateSchema>;
