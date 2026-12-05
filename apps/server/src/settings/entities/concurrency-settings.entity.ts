import { z } from 'zod';

export const concurrencySettingsSchema = z.object({
  maxConcurrentAi: z.int().min(1).max(8),
  maxQueuedAi: z.int().min(0).max(64)
});

export type ConcurrencySettings = z.infer<typeof concurrencySettingsSchema>;

export const defaultConcurrencySettings: ConcurrencySettings = {
  maxConcurrentAi: 2,
  maxQueuedAi: 16
};
