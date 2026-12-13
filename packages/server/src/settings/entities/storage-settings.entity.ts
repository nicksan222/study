import { z } from 'zod';

/** The snapshot revision the connected Turso database received last, and when. */
export const tursoUploadSchema = z.object({
  revision: z.uuid(),
  uploadedAtMs: z.int().nonnegative()
});

export type TursoUpload = z.infer<typeof tursoUploadSchema>;

/**
 * Where the library's database lives. A null mode means the person has not chosen yet; Turso
 * keeps the verified database origin, never its token.
 */
export const storageSettingsSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.null() }),
  z.object({ mode: z.literal('local') }),
  z.object({
    mode: z.literal('turso'),
    url: z.url(),
    lastUpload: tursoUploadSchema.optional()
  })
]);

export type StorageSettings = z.infer<typeof storageSettingsSchema>;
