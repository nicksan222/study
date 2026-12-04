import { z } from 'zod';

import { versionIdSchema } from '../../ids.ts';

export const noteBodySchema = z.object({
  text: z.string(),
  versionId: versionIdSchema.nullable()
});

export type NoteBody = z.infer<typeof noteBodySchema>;
