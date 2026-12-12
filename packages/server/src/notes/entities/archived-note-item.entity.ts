import { z } from 'zod';

import { messageIdSchema, pageIdSchema, sourceIdSchema } from '../../api/ids.ts';

/** Archive state belongs to a note membership, never to another note's shared original. */
export const noteArchiveTargetSchema = z.union([
  z.object({ kind: z.literal('message'), id: messageIdSchema }),
  z.object({ kind: z.literal('page'), id: pageIdSchema }),
  z.object({ kind: z.literal('source'), id: sourceIdSchema })
]);

export type NoteArchiveTarget = z.infer<typeof noteArchiveTargetSchema>;

export const archivedNoteItemSchema = z.object({
  target: noteArchiveTargetSchema,
  name: z.string(),
  archivedAt: z.bigint()
});

export type ArchivedNoteItem = z.infer<typeof archivedNoteItemSchema>;
