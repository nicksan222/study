/** @file The Projects service: its operations, each run in one transaction over the store. */

import { ProjectsStore } from '#server/features/projects/store/index';
import { defineService } from '#server/platform/definitions/define-service';

import * as change from './change.ts';
import * as create from './create.ts';
import * as notes from './notes.ts';
import * as read from './read.ts';

export const Projects = defineService('study/Projects', ProjectsStore, {
  ...read,
  ...create,
  ...change,
  ...notes
});
