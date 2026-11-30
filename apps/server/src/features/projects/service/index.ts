/** @file Composes projects application operations behind the feature boundary. */

import { defineService } from '@study/server';
import { Effect } from 'effect';

import { projectOperations } from './projects.ts';

export const Projects = defineService('study/Projects', Effect.sync(projectOperations), {});
