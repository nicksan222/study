import { z } from 'zod';

import { allDependencies, mutation, query } from '../api/protocol.ts';
import {
  createProjectInputSchema,
  projectIdInputSchema,
  projectNoteInputSchema,
  renameProjectInputSchema,
  setExamInputSchema,
  setProjectIconInputSchema
} from './dto/project-inputs.dto.ts';
import { projectPageInputSchema, projectPageSchema } from './dto/project-page.dto.ts';
import { projectSchema } from './entities/project.entity.ts';

const reads = { dependencies: allDependencies, refresh: 'database' } as const;

const writes = { changes: ['projects'] } as const;

export const projectsContract = {
  addNote: mutation(projectNoteInputSchema, z.void(), writes),
  removeNote: mutation(projectNoteInputSchema, z.void(), writes),
  get: query(projectIdInputSchema, projectSchema, reads),
  find: query(projectIdInputSchema, projectSchema.nullable(), reads),
  list: query(projectPageInputSchema, projectPageSchema, reads),
  create: mutation(createProjectInputSchema, projectSchema, writes),
  rename: mutation(renameProjectInputSchema, projectSchema, writes),
  delete: mutation(projectIdInputSchema, z.boolean(), writes),
  setIcon: mutation(setProjectIconInputSchema, projectSchema, writes),
  setExam: mutation(setExamInputSchema, projectSchema, writes)
};
