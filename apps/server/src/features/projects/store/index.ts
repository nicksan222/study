/** @file Project row access; its writes refresh live queries on `projects`. */

import { defineStore } from '@study/server';
import type { BoundStore } from '@study/server';

import { makeNoteRows } from './notes.ts';
import { makeProjectRows } from './projects.ts';

export const ProjectsStore = defineStore('projects', makeProjectRows, makeNoteRows);

export type ProjectsStore = BoundStore<typeof ProjectsStore>;
