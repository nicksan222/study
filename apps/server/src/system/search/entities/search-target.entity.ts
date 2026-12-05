import { z } from 'zod';

import { noteIdSchema, projectIdSchema } from '../../../api/ids.ts';

export const projectSearchTargetSchema = z.object({
  type: z.literal('project'),
  id: projectIdSchema
});

export const noteSearchTargetSchema = z.object({
  type: z.literal('note'),
  noteId: noteIdSchema
});
