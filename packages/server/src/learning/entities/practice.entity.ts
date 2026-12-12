import { z } from 'zod';

import { errorKindSchema } from '../../api/errors.ts';
import { materialVersionIdSchema, projectIdSchema, quizAttemptIdSchema } from '../../api/ids.ts';
import { contentInputSchema } from '../../api/inputs.ts';

export const practiceSlotSchema = z.object({
  slotId: z.uuid(),
  projectId: projectIdSchema,
  epoch: z.uuid(),
  ordinal: z.bigint(),
  kind: z.enum(['choice', 'open']),
  status: z.enum(['pending', 'ready', 'answered', 'cancelled', 'failed']),
  generationAttempt: z.bigint(),
  failureKind: errorKindSchema.nullable(),
  inputs: z.array(contentInputSchema),
  versionId: materialVersionIdSchema.nullable(),
  attemptId: quizAttemptIdSchema.nullable()
});

export type PracticeSlot = z.infer<typeof practiceSlotSchema>;

export const practiceSchema = z.object({
  projectId: projectIdSchema,
  enabled: z.boolean(),
  epoch: z.string().nullable(),
  slots: z.array(practiceSlotSchema)
});

export type Practice = z.infer<typeof practiceSchema>;
