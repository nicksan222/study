/** @file Owns projects within this feature. */

import type {
  createProjectInputSchema,
  projectPageInputSchema,
  renameProjectInputSchema,
  setExamInputSchema
} from '@study/contracts';
import { StudyError } from '@study/contracts';
import { atomic, pageById, storeOperation } from '@study/server';

import { ProjectsStore } from '#server/features/projects/store/index';

function nameOf(value: string) {
  const name = value.trim();

  if (!name || [...name].length > 100)
    throw new StudyError('invalid_input', 'invalid project name');

  return name;
}

function examOf(day: string | null) {
  if (day === null) return null;

  const match = /^(\d{1,4})-(\d{1,2})-(\d{1,2})$/.exec(day);

  if (!match) throw new StudyError('invalid_input', 'invalid exam date');

  const year = Number(match[1]);
  const month = Number(match[2]);
  const date = Number(match[3]);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

  if (month < 1 || month > 12 || date < 1 || date > days[month - 1]!)
    throw new StudyError('invalid_input', 'invalid exam date');

  return `${match[1]!.padStart(4, '0')}-${match[2]!.padStart(2, '0')}-${match[3]!.padStart(2, '0')}`;
}

const projectPage = atomic((tx, input: typeof projectPageInputSchema.Type) =>
  tx.store(ProjectsStore).projects(input)
);

export function projectOperations() {
  return {
    addMaterial: storeOperation(ProjectsStore, 'addMaterial'),
    removeMaterial: storeOperation(ProjectsStore, 'removeMaterial'),
    addNote: storeOperation(ProjectsStore, 'addNote'),
    removeNote: storeOperation(ProjectsStore, 'removeNote'),
    project: storeOperation(ProjectsStore, 'project'),
    findProject: storeOperation(ProjectsStore, 'findProject'),
    projects: (input: typeof projectPageInputSchema.Type) => pageById(projectPage, input),
    ensureProject: atomic((tx, input: typeof createProjectInputSchema.Type) =>
      tx.store(ProjectsStore).ensureProject({ name: nameOf(input.name) })
    ),
    createProject: atomic((tx, input: typeof createProjectInputSchema.Type) =>
      tx.store(ProjectsStore).createProject({ name: nameOf(input.name) })
    ),
    renameProject: atomic((tx, input: typeof renameProjectInputSchema.Type) =>
      tx.store(ProjectsStore).renameProject({ ...input, name: nameOf(input.name) })
    ),
    deleteProject: storeOperation(ProjectsStore, 'deleteProject'),
    setIcon: storeOperation(ProjectsStore, 'setIcon'),
    setExam: atomic((tx, input: typeof setExamInputSchema.Type) =>
      tx.store(ProjectsStore).setExam({ ...input, examOn: examOf(input.examOn) })
    )
  };
}
