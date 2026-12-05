import { z } from 'zod';

import { recordingIdSchema } from '../../ids.ts';

const recordingCopySchema = z.object({
  originalId: recordingIdSchema,
  copiedId: recordingIdSchema
});

export type RecordingCopy = z.infer<typeof recordingCopySchema>;
