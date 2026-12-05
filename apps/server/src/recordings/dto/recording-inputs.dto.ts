import { z } from 'zod';

import { noteIdSchema, recordingIdSchema } from '../../api/ids.ts';

export const createRecordingInputSchema = z.object({ id: noteIdSchema });

export type CreateRecordingInput = z.infer<typeof createRecordingInputSchema>;

export const recordingIdInputSchema = z.object({ id: recordingIdSchema });

export type RecordingIdInput = z.infer<typeof recordingIdInputSchema>;

export const appendRecordingInputSchema = z.object({
  id: recordingIdSchema,
  samples: z.array(z.int().min(-32768).max(32767)).min(1).max(960000)
});

export type AppendRecordingInput = z.infer<typeof appendRecordingInputSchema>;

export const postRecordingInputSchema = z.object({
  note: noteIdSchema,
  recording: recordingIdSchema,
  name: z.string().min(1).max(255)
});

export type PostRecordingInput = z.infer<typeof postRecordingInputSchema>;

export const recordingPostInputSchema = z.object({ requestId: z.string().min(1) });

export type RecordingPostInput = z.infer<typeof recordingPostInputSchema>;
