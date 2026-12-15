import { z } from 'zod';

import { noteIdSchema, projectIdSchema } from '../../api/ids.ts';
import { projectIconSchema } from '../entities/project.entity.ts';
import { ProjectInputsValidation } from './project-inputs.validation.ts';

const projectNameInputSchema = z.string().trim().refine(ProjectInputsValidation.name);

export const createProjectInputSchema = z.object({ name: projectNameInputSchema });

export const projectIdInputSchema = z.object({ id: projectIdSchema });

export const renameProjectInputSchema = z.object({
  id: projectIdSchema,
  name: projectNameInputSchema
});

export const setProjectIconInputSchema = z.object({ id: projectIdSchema, icon: projectIconSchema });

/** An actual calendar day written as YYYY-MM-DD. */
const examDaySchema = z.iso.date();

export const setExamInputSchema = z.object({
  id: projectIdSchema,
  examOn: examDaySchema.nullable()
});

export const projectNoteInputSchema = z.object({
  projectId: projectIdSchema,
  noteId: noteIdSchema
});

export type CreateProjectInput = z.infer<typeof createProjectInputSchema>;

export type ProjectIdInput = z.infer<typeof projectIdInputSchema>;

export type RenameProjectInput = z.infer<typeof renameProjectInputSchema>;

export type SetProjectIconInput = z.infer<typeof setProjectIconInputSchema>;

export type SetExamInput = z.infer<typeof setExamInputSchema>;

export type ProjectNoteInput = z.infer<typeof projectNoteInputSchema>;
