import { z } from 'zod';

import { recordingIdSchema } from '../../api/ids.ts';
import { recordingViewSchema } from '../entities/recording.entity.ts';

export const recordingPageInputSchema = z.object({
  limit: z.int().min(1).max(100),
  before: recordingIdSchema.optional()
});

export type RecordingPageInput = z.infer<typeof recordingPageInputSchema>;

export const recordingPageSchema = z.object({
  items: z.array(recordingViewSchema),
  next: recordingIdSchema.nullable()
});

export type RecordingPage = z.infer<typeof recordingPageSchema>;
