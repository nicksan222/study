/** @file Registers the projects service operations and acquires shared resources. */

import { defineService, useStore } from '@study/server';

import { ProjectsStore } from '#server/features/projects/store/index';

import { addMaterial } from './add-material.ts';
import { addNote } from './add-note.ts';
import { createProject } from './create-project.ts';
import { deleteProject } from './delete-project.ts';
import { ensureProject } from './ensure-project.ts';
import { listProjects } from './list-projects.ts';
import { removeMaterial } from './remove-material.ts';
import { removeNote } from './remove-note.ts';
import { renameProject } from './rename-project.ts';
import { setExam } from './set-exam.ts';
import { setProjectIcon } from './set-project-icon.ts';

export const Projects = defineService('study/Projects', function* () {
  const store = yield* useStore(ProjectsStore);

  return {
    project: store.project,
    findProject: store.findProject,
    projects: listProjects(store.projects),
    addMaterial,
    removeMaterial,
    addNote,
    removeNote,
    ensureProject,
    createProject,
    renameProject,
    deleteProject,
    setIcon: setProjectIcon,
    setExam
  };
});
