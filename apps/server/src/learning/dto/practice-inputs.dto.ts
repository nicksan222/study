import { z } from 'zod';

import { materialVersionIdSchema, projectIdSchema } from '../../api/ids.ts';
import { contentInputSchema } from '../../api/inputs.ts';
import { quizAnswerSchema } from '../entities/quiz-answer.entity.ts';

export const practiceInputSchema = z.object({ projectId: projectIdSchema });

export type PracticeInput = z.infer<typeof practiceInputSchema>;

export const startPracticeInputSchema = z.object({
  projectId: projectIdSchema,
  inputs: z.array(contentInputSchema).min(1).max(20)
});

export type StartPracticeInput = z.infer<typeof startPracticeInputSchema>;

export const answerPracticeQuestionInputSchema = z.object({
  slotId: z.uuid(),
  answer: quizAnswerSchema
});

export type AnswerPracticeQuestionInput = z.infer<typeof answerPracticeQuestionInputSchema>;

export const retryPracticeQuestionInputSchema = z.object({ slotId: z.uuid() });

export type RetryPracticeQuestionInput = z.infer<typeof retryPracticeQuestionInputSchema>;

const publishPracticeSlotInputSchema = z.object({
  slotId: z.uuid(),
  versionId: materialVersionIdSchema
});

export type PublishPracticeSlotInput = z.infer<typeof publishPracticeSlotInputSchema>;
