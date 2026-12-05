import { Workflow } from '@nestjs/workflows';
import type { WorkflowContext } from '@nestjs/workflows';
import type { gradeOutputSchema, QuizAttempt } from '@study/contracts';
import type { z } from 'zod';

import { AgentRunner } from '../../core/ai/agent-runner.service.ts';
import { eventOf, StartsOn } from '../../core/outbox/outbox.decorators.ts';
import type { OutboxEventOf, OutboxInput } from '../../core/outbox/outbox.decorators.ts';
import { LearningGradeAgent } from '../agents/learning-grade.agent.ts';
import { LearningService } from '../learning.service.ts';
import { exhausted, outcome, settled } from './support/step-outcome.ts';

type GradeOutput = z.infer<typeof gradeOutputSchema>;

type SubmittedEvent = OutboxEventOf<'QuizAnswerSubmitted'>;

const scores = { correct: 1, partly: 0.5, incorrect: 0 } as const;

/** Grades a submitted open answer and publishes the grade while it is the question's latest. */
@StartsOn('QuizAnswerSubmitted', { subscription: 'learning/quiz-grading' })
@Workflow('learning.quiz-grading')
export class GradingWorkflow {
  constructor(
    private readonly learning: LearningService,
    private readonly agents: AgentRunner
  ) {}

  async run(ctx: WorkflowContext, input: OutboxInput): Promise<QuizAttempt> {
    const event = eventOf(input) as SubmittedEvent;
    const graded = await ctx
      .step('grade-answer', ({ signal }) =>
        outcome(async () => {
          const snapshot = this.learning.gradingSnapshot(event);
          const output = await this.agents.run(
            LearningGradeAgent,
            {
              prompt: JSON.stringify({
                question: snapshot.prompt,
                reference: snapshot.referenceAnswer,
                answer: snapshot.learnerAnswer
              })
            },
            { maxRetries: 0, signal }
          );

          this.learning.gradingSnapshot(event);

          return output;
        })
      )
      .catch(exhausted);
    const grade = settled<GradeOutput>(graded);
    const published = await ctx
      .step('publish-grade', () =>
        outcome(() =>
          this.learning.publishGrade({
            attemptId: event.attemptId,
            questionId: event.questionId,
            expectedAnswerHash: event.answerHash,
            score: scores[grade.verdict],
            feedback: grade.feedback
          })
        )
      )
      .catch(exhausted);

    return settled<QuizAttempt>(published);
  }
}
