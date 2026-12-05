import { Workflow } from '@nestjs/workflows';
import type { WorkflowContext, WorkflowRunner } from '@nestjs/workflows';
import type { gradeOutputSchema } from '@study/contracts';
import type { z } from 'zod';

import { AgentRunner } from '../../../core/ai/agent-runner.service.ts';
import { eventOf, StartsOn } from '../../../core/outbox/outbox.decorators.ts';
import type { OutboxEventOf, OutboxInput } from '../../../core/outbox/outbox.decorators.ts';
import { jsonSafe } from '../../../core/workflows/schema-json.service.ts';
import { exhausted, outcome, settled } from '../../../core/workflows/workflow-engine.module.ts';
import { LearningService } from '../../learning.service.ts';
import { LearningGradeAgent } from '../agents/learning-grade.agent.ts';

type GradeOutput = z.infer<typeof gradeOutputSchema>;

type SubmittedEvent = OutboxEventOf<'QuizAnswerSubmitted'>;

const scores = { correct: 1, partly: 0.5, incorrect: 0 } as const;

/**
 * Grades a submitted open answer and publishes the grade while it is the question's latest. The
 * output is the graded attempt in its JSON form.
 */
@StartsOn('QuizAnswerSubmitted', { subscription: 'learning/quiz-grading' })
@Workflow('learning.quiz-grading')
export class GradingWorkflow implements WorkflowRunner<OutboxInput, unknown> {
  constructor(
    private readonly learning: LearningService,
    private readonly agents: AgentRunner
  ) {}

  async run(ctx: WorkflowContext, input: OutboxInput): Promise<unknown> {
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
          jsonSafe(
            this.learning.publishGrade({
              attemptId: event.attemptId,
              questionId: event.questionId,
              expectedAnswerHash: event.answerHash,
              score: scores[grade.verdict],
              feedback: grade.feedback
            })
          )
        )
      )
      .catch(exhausted);

    return settled<unknown>(published);
  }
}
