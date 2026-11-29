/** @file Composes recordings application operations behind the feature boundary. */

import { defineService } from '@study/server';

import { recordingOperations } from './recordings.ts';

export const Recordings = defineService('study/Recordings', recordingOperations);
