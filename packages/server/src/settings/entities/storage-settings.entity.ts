import { z } from 'zod';

/** Where the library's database lives; synced storage can join this list later. */
export const storageModeSchema = z.enum(['local']);

/** A null mode means the person has not chosen a library location yet. */
export const storageSettingsSchema = z.object({ mode: storageModeSchema.nullable() });

export type StorageSettings = z.infer<typeof storageSettingsSchema>;
