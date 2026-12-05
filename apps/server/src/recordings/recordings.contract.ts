import { z } from 'zod';

import { allDependencies, mutation, query } from '../api/protocol.ts';
import {
  appendRecordingInputSchema,
  createRecordingInputSchema,
  postRecordingInputSchema,
  recordingIdInputSchema,
  recordingPostInputSchema
} from './dto/recording-inputs.dto.ts';
import { recordingPageInputSchema, recordingPageSchema } from './dto/recording-page.dto.ts';
import { recordingPostSchema, recordingViewSchema } from './entities/recording.entity.ts';

const reads = { dependencies: allDependencies, refresh: 'database' } as const;

const writes = { changes: ['recordings'] } as const;

export const recordingsContract = {
  create: mutation(createRecordingInputSchema, recordingViewSchema, writes),
  append: mutation(appendRecordingInputSchema, z.void(), writes),
  get: query(recordingIdInputSchema, recordingViewSchema, reads),
  list: query(recordingPageInputSchema, recordingPageSchema, reads),
  delete: mutation(recordingIdInputSchema, z.boolean(), writes),
  recordingPost: query(recordingPostInputSchema, recordingPostSchema, reads),
  postRecording: mutation(postRecordingInputSchema, recordingPostSchema, writes)
};
