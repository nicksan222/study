import { z } from 'zod';

import {
  materialVersionIdSchema,
  quizAttemptIdSchema,
  quizQuestionIdSchema
} from '../../api/ids.ts';
import { quizSettingsSchema } from '../../settings/entities/quiz-settings.entity.ts';
import { quizAnswerSchema } from '../entities/quiz-answer.entity.ts';

export const attemptInputSchema = z.object({ attemptId: quizAttemptIdSchema });

export type AttemptInput = z.infer<typeof attemptInputSchema>;

export const answerQuestionInputSchema = attemptInputSchema.extend({
  questionId: quizQuestionIdSchema,
  answer: quizAnswerSchema
});

export type AnswerQuestionInput = z.infer<typeof answerQuestionInputSchema>;

export const startQuizInputSchema = z.object({
  versionId: materialVersionIdSchema,
  configuration: quizSettingsSchema.optional()
});

export type StartQuizInput = z.infer<typeof startQuizInputSchema>;

const publishGradeInputSchema = attemptInputSchema.extend({
  questionId: quizQuestionIdSchema,
  score: z.number().min(0).max(1),
  feedback: z.string().max(100000).nullable(),
  expectedAnswerHash: z.string().regex(/^[0-9a-f]{64}$/)
});

export type PublishGradeInput = z.infer<typeof publishGradeInputSchema>;
