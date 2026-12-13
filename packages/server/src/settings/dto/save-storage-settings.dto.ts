import { z } from 'zod';

/** Only this device can be chosen directly; Turso is chosen by connecting a database. */
export const saveStorageSettingsSchema = z.object({ mode: z.literal('local') });

export type SaveStorageSettings = z.infer<typeof saveStorageSettingsSchema>;

export const connectTursoSchema = z.object({
  url: z.string().trim().min(1),
  token: z.string().trim().min(1)
});

export type ConnectTurso = z.infer<typeof connectTursoSchema>;

/** `overwrite` confirms replacing an upload this device has not downloaded. */
export const uploadToTursoSchema = z.object({ overwrite: z.boolean().optional() });

export type UploadToTurso = z.infer<typeof uploadToTursoSchema>;
