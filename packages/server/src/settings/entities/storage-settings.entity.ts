import { z } from 'zod';

/**
 * Where the library's database lives. A null mode means the person has not chosen yet; Turso
 * keeps the verified database origin, never its token.
 */
export const storageSettingsSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.null() }),
  z.object({ mode: z.literal('local') }),
  z.object({ mode: z.literal('turso'), url: z.url() })
]);

export type StorageSettings = z.infer<typeof storageSettingsSchema>;
