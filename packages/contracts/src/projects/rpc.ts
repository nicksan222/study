import { Schema } from 'effect';

import { failureSchema } from '../errors.ts';
import { projectIdSchema, noteIdSchema } from '../ids.ts';
import { allDependencies, endpointGroup, liveQuery, mutation } from '../protocol.ts';
import { projectSchema, projectIconSchema } from './schemas.ts';

export const projectPageInputSchema = Schema.Struct({
  limit: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 100 })),
  before: Schema.optional(projectIdSchema)
});

export const projectPageSchema = Schema.Struct({
  items: Schema.Array(projectSchema),
  next: Schema.NullOr(projectIdSchema)
});

export const createProjectInputSchema = Schema.Struct({ name: Schema.String });

export const projectIdInputSchema = Schema.Struct({ id: projectIdSchema });

export const renameProjectInputSchema = Schema.Struct({ id: projectIdSchema, name: Schema.String });

export const setProjectIconInputSchema = Schema.Struct({
  id: projectIdSchema,
  icon: projectIconSchema
});

/** A real calendar day written as `YYYY-MM-DD`. */
export const examDaySchema = Schema.String.check(
  Schema.makeFilter((day: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;

    const date = new Date(`${day}T00:00:00Z`);

    return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(day);
  })
);

export const setExamInputSchema = Schema.Struct({
  id: projectIdSchema,
  examOn: Schema.NullOr(examDaySchema)
});

export const projectNoteInputSchema = Schema.Struct({
  projectId: projectIdSchema,
  noteId: noteIdSchema
});

export const projectsEndpoints = {
  addNote: mutation(
    'projects.addNote',
    {
      payload: projectNoteInputSchema,
      success: Schema.Void,
      error: failureSchema
    },
    { changes: ['projects'] }
  ),
  get: liveQuery(
    'projects.project',
    {
      payload: projectIdInputSchema,
      success: projectSchema,
      error: failureSchema
    },
    { dependencies: allDependencies, refresh: 'database' }
  ),
  find: liveQuery(
    'projects.findProject',
    {
      payload: projectIdInputSchema,
      success: Schema.Option(projectSchema),
      error: failureSchema
    },
    { dependencies: allDependencies, refresh: 'database' }
  ),
  list: liveQuery(
    'projects.projects',
    {
      payload: projectPageInputSchema,
      success: projectPageSchema,
      error: failureSchema
    },
    { dependencies: allDependencies, refresh: 'database' }
  ),
  create: mutation(
    'projects.createProject',
    {
      payload: createProjectInputSchema,
      success: projectSchema,
      error: failureSchema
    },
    { changes: ['projects'] }
  ),
  rename: mutation(
    'projects.renameProject',
    {
      payload: renameProjectInputSchema,
      success: projectSchema,
      error: failureSchema
    },
    { changes: ['projects'] }
  ),
  delete: mutation(
    'projects.deleteProject',
    {
      payload: projectIdInputSchema,
      success: Schema.Boolean,
      error: failureSchema
    },
    { changes: ['projects'] }
  ),
  setIcon: mutation(
    'projects.setIcon',
    {
      payload: setProjectIconInputSchema,
      success: projectSchema,
      error: failureSchema
    },
    { changes: ['projects'] }
  )
};

export const ProjectsRpc = endpointGroup(projectsEndpoints);

export type ProjectPageInput = typeof projectPageInputSchema.Type;

export type CreateProjectInput = typeof createProjectInputSchema.Type;

export type ProjectIdInput = typeof projectIdInputSchema.Type;

export type RenameProjectInput = typeof renameProjectInputSchema.Type;

export type SetProjectIconInput = typeof setProjectIconInputSchema.Type;

export type SetExamInput = typeof setExamInputSchema.Type;

export type ProjectNoteInput = typeof projectNoteInputSchema.Type;
