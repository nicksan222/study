import { z } from 'zod';

export const materialSettingsSchema = z.object({ sift: z.boolean() });

export type MaterialSettings = z.infer<typeof materialSettingsSchema>;
