import { z } from 'zod';

export const connectSyncSchema = z.object({
  provider: z.literal('turso'),
  platformKey: z.string().min(1),
  /** The existing database the user agreed to sync with, as `sync.connect` reported it. */
  confirmedHostname: z.string().optional()
});

export type ConnectSyncInput = z.infer<typeof connectSyncSchema>;
