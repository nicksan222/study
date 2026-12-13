import { z } from 'zod';

/** The snapshot revision the connected Turso database received last, and when. */
export const tursoUploadSchema = z.object({
  revision: z.uuid(),
  uploadedAtMs: z.int().nonnegative()
});

export type TursoUpload = z.infer<typeof tursoUploadSchema>;

/** A verified connection, and whether its database already holds an uploaded library. */
export const tursoConnectionSchema = z.object({ hasLibrary: z.boolean() });

export type TursoConnection = z.infer<typeof tursoConnectionSchema>;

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

/**
 * Automatic uploading in this session: a change waits out a quiet period, then uploads. A
 * conflict pauses it until a confirmed upload or a download; a failure waits for the next change.
 * `tokenMissing` marks a connection this device holds no token for, until one is entered.
 */
export const tursoSyncSchema = z.object({
  status: z.enum(['idle', 'pending', 'uploading', 'conflict', 'failed']),
  tokenMissing: z.literal(true).optional()
});

export type TursoSync = z.infer<typeof tursoSyncSchema>;
