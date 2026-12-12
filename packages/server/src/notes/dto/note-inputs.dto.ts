import { z } from 'zod';

import { noteIdSchema, projectIdSchema, sourceIdSchema, versionIdSchema } from '../../api/ids.ts';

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
