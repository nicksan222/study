import { z } from 'zod';

import { noteIdSchema, projectIdSchema, sourceIdSchema, versionIdSchema } from '#api/ids';
import { binaryBytesSchema } from '#api/wire';

export const noteIdInputSchema = z.object({ id: noteIdSchema });

export type NoteIdInput = z.infer<typeof noteIdInputSchema>;

export const createNoteInputSchema = z.object({
  project: projectIdSchema.optional(),
  title: z.string()
});

export type CreateNoteInput = z.infer<typeof createNoteInputSchema>;

export const createUntitledNoteInputSchema = z.object({
  project: projectIdSchema.optional(),
  initialMessage: z
    .object({
      text: z.string(),
      notebookBody: z.literal(true).optional(),
      sourceIds: z.array(sourceIdSchema).optional()
    })
    .optional()
});

export type CreateUntitledNoteInput = z.infer<typeof createUntitledNoteInputSchema>;

/** A note made from an uploaded file or from the page at a web address. */
export const importNoteInputSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('file'),
    project: projectIdSchema.optional(),
    name: z.string().trim().min(1).max(255),
    bytes: binaryBytesSchema
  }),
  z.object({
    kind: z.literal('url'),
    project: projectIdSchema.optional(),
    url: z.string().trim().min(1).max(2048)
  })
]);

export type ImportNoteInput = z.infer<typeof importNoteInputSchema>;

export const renameNoteInputSchema = z.object({ id: noteIdSchema, title: z.string() });

export type RenameNoteInput = z.infer<typeof renameNoteInputSchema>;

export const countNotesInputSchema = z.object({ project: projectIdSchema.nullable().optional() });

export type CountNotesInput = z.infer<typeof countNotesInputSchema>;

export const mergeNotesInputSchema = z.object({
  noteIds: z.array(noteIdSchema).min(2).max(20),
  intentKey: z.string().min(1).max(200)
});

export type MergeNotesInput = z.infer<typeof mergeNotesInputSchema>;

export const noteBodyInputSchema = z.object({ noteId: noteIdSchema });

export type NoteBodyInput = z.infer<typeof noteBodyInputSchema>;

export const saveNoteBodyInputSchema = z.object({
  ...noteBodyInputSchema.shape,
  text: z.string(),
  expectedVersionId: versionIdSchema.nullable()
});

export type SaveNoteBodyInput = z.infer<typeof saveNoteBodyInputSchema>;

export const captureStudyEvidenceInputSchema = z.object({
  noteId: noteIdSchema,
  projectId: projectIdSchema
});

export type CaptureStudyEvidenceInput = z.infer<typeof captureStudyEvidenceInputSchema>;
