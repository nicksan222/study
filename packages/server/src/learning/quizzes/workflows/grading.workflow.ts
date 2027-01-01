import { Workflow } from '@nestjs/workflows';
import type { WorkflowContext, WorkflowRunner } from '@nestjs/workflows';
import type { z } from 'zod';

import { AgentRunner } from '#core/ai';
import { eventOf, StartsOn } from '#core/outbox';
import type { OutboxEventOf, OutboxInput } from '#core/outbox';
import {
  exhausted,
  jsonSafe,
  outcome,
  settled,
  WorkflowConfigurationService
} from '#core/workflows';
import type { StepOutcome } from '#core/workflows';
import { configurationWaitReasonSchema } from '#workflows/api';

import { LearningService } from '../../learning.service.ts';
import { LearningGradeAgent } from '../agents/learning-grade.agent.ts';
import type { gradeOutputSchema } from '../dto/grade.dto.ts';

type GradeOutput = z.infer<typeof gradeOutputSchema>;

type SubmittedEvent = OutboxEventOf<'QuizAnswerSubmitted'>;

const scores = { correct: 1, partly: 0.5, incorrect: 0 } as const;

/**
 * Grades a submitted open answer and publishes the grade while it is the question's latest. It
 * parks while the model needs configuration and grades once the settings change. The output is
 * the graded attempt in its JSON form.
 */
@StartsOn('QuizAnswerSubmitted', { subscription: 'learning/quiz-grading' })
@Workflow('learning.quiz-grading')
export class GradingWorkflow implements WorkflowRunner<OutboxInput, unknown> {
  constructor(
    private readonly learning: LearningService,
    private readonly agents: AgentRunner,
    private readonly configuration: WorkflowConfigurationService
  ) {}

  async run(ctx: WorkflowContext, input: OutboxInput): Promise<unknown> {
    const event = eventOf(input) as SubmittedEvent;
    const grading = (name: string) =>
      ctx
        .step(name, ({ signal }) =>
          outcome(async () => {
            const snapshot = await this.learning.gradingSnapshot(event);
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

            await this.learning.gradingSnapshot(event);

            return output;
          })
        )
        .catch(exhausted);

    // Runs journaled before the wait existed start with this step, so it precedes the wait's own.
    const first: StepOutcome<GradeOutput> = await grading('grade-answer');
    const graded =
      first.ok || !configurationWaitReasonSchema.safeParse(first.kind).success
        ? first
        : await this.configuration.runWhenConfigured<GradeOutput>(ctx, (round) =>
            grading(`grade-answer/${round + 1}`)
          );
    const grade = settled<GradeOutput>(graded);
    const published = await ctx
      .step('publish-grade', () =>
        outcome(async () =>
          jsonSafe(
            await this.learning.publishGrade({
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
