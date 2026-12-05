import { z } from 'zod';

import { noteIdSchema } from '../../api/ids.ts';
import { noteMessageSnapshotSchema } from './note-context.entity.ts';
import { titleSourceSchema } from './note.entity.ts';

export const titleSnapshotSchema = z.object({
  requestId: z.string(),
  noteId: noteIdSchema,
  contextRevision: z.bigint(),
  titleSource: titleSourceSchema,
  title: z.string(),
  messages: z.array(noteMessageSnapshotSchema)
});

export type TitleSnapshot = z.infer<typeof titleSnapshotSchema>;

export const titleRequestSchema = z.object({
  requestId: z.string(),
  noteId: noteIdSchema
});

export type TitleRequest = z.infer<typeof titleRequestSchema>;
