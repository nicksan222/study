/** @file Owns grading within this feature. */

import {
  failureSchema,
  gradeOutputSchema,
  quizAnswerSubmittedSchema,
  quizAttemptSchema
} from '@study/contracts';
import { agentGeneration, defineWorkflow, defineWorkflowHandler } from '@study/server';
import { Schema } from 'effect';

import { learningGradeAgent } from '#server/features/learning/agents/learning-grade';
import { Learning } from '#server/features/learning/service/index';

export const quizGradingWorkflow = defineWorkflow({
  name: 'quiz-grading',
  version: 1,
  payload: Schema.Struct({ event: quizAnswerSubmittedSchema }),
  success: quizAttemptSchema,
  error: failureSchema,
  idempotencyKey: ({ event }) => event.eventId
});

export const quizGradingRegistration = defineWorkflowHandler(quizGradingWorkflow, {
  uses: { learning: Learning, gradeAgent: agentGeneration(learningGradeAgent) },
  execute: async ({ step, publish }, { event }) => {
    const grade = await step(
      { name: 'grade-answer', success: gradeOutputSchema, retry: 'resumable' },
      async ({ learning, gradeAgent }) => {
        const snapshot = await learning.gradingSnapshot(event);

        return gradeAgent.generate(
          {
            prompt: JSON.stringify({
              question: snapshot.prompt,
              reference: snapshot.referenceAnswer,
              answer: snapshot.learnerAnswer
            })
          },
          { maxRetries: 0, preflight: () => learning.gradingSnapshot(event) }
        );
      }
    );

    return publish({ name: 'publish-grade', success: quizAttemptSchema }, ({ learning }) =>
      learning.publishGrade({
        attemptId: event.attemptId,
        questionId: event.questionId,
        expectedAnswerHash: event.answerHash,
        score: grade.verdict === 'correct' ? 1 : grade.verdict === 'partly' ? 0.5 : 0,
        feedback: grade.feedback
      })
    );
  },
  triggers: [
    {
      subscription: 'quiz-grading',
      event: 'QuizAnswerSubmitted',
      emits: []
    }
  ]
});

export const { handler: quizGradingHandler } = quizGradingRegistration;
