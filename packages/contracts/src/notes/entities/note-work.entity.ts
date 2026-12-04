import { z } from 'zod';

import { executionSchema } from '../../workflows/entities/execution.entity.ts';

export const noteWorkKindSchema = z.enum(['transform', 'reply', 'attachment', 'title']);

export type NoteWorkKind = z.infer<typeof noteWorkKindSchema>;

export const noteWorkItemSchema = z.object({
  kind: noteWorkKindSchema,
  title: z.string().nullable(),
  requestId: z.string(),
  execution: executionSchema
});

export type NoteWorkItem = z.infer<typeof noteWorkItemSchema>;
