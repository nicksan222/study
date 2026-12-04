/** @file The Recordings service: recording, posting and the merge-time copy participant. */

import { defineService, storeParticipants } from '@study/server';

import { RecordingsStore } from '#server/features/recordings/store/index';

import * as post from './post.ts';
import * as read from './read.ts';
import * as record from './record.ts';

export const Recordings = defineService(
  'study/Recordings',
  { ...read, ...record, ...post },
  storeParticipants(RecordingsStore, { copyNotesInTransaction: 'copyRecordings' })
);
