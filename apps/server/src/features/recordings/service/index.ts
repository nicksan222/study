/** @file The Recordings service: recording, posting and the merge-time copy participant. */

import type { NoteId } from '@study/contracts';
import { defineService } from '@study/server';
import type { Transaction } from '@study/server';

import { RecordingsStore } from '#server/features/recordings/store/index';

import * as post from './post.ts';
import * as read from './read.ts';
import * as record from './record.ts';

export const Recordings = defineService(
  'study/Recordings',
  {},
  () => ({ ...read, ...record, ...post }),
  {
    copyNotesInTransaction: (
      tx: Transaction,
      input: { readonly noteIds: readonly NoteId[]; readonly targetNoteId: NoteId }
    ) => tx.store(RecordingsStore).copyRecordings(input)
  }
);
