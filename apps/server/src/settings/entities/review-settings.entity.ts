import { z } from 'zod';

export const reviewSettingsSchema = z.object({ newCardsPerDay: z.int().min(0).max(10000) });

export type ReviewSettings = z.infer<typeof reviewSettingsSchema>;
