import { z } from 'zod';

import { versionIdSchema } from '#api/ids';

export const noteBodySchema = z.object({
  text: z.string(),
  versionId: versionIdSchema.nullable()
});

export type NoteBody = z.infer<typeof noteBodySchema>;
