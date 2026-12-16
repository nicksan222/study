import { z } from 'zod';

export const syncConnectionSchema = z.object({
  /** `confirmation_required` asks the user before joining a database that already exists. */
  status: z.enum(['connected', 'confirmation_required']),
  hostname: z.string()
});

export const syncStatusSchema = z.object({
  /** The provider database this library replicates with; null while it stays local. */
  database: z.string().nullable(),
  /** When the last exchange with it finished, in epoch milliseconds. */
  lastSyncedAt: z.number().nullable(),
  /** The last exchange failed; the runner retries with a growing delay. */
  failing: z.boolean()
});

export type SyncConnection = z.infer<typeof syncConnectionSchema>;

export type SyncStatus = z.infer<typeof syncStatusSchema>;
