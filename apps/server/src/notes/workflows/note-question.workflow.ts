import { Workflow } from '@nestjs/workflows';
import type { WorkflowContext, WorkflowRunner } from '@nestjs/workflows';
import { StudyError } from '@study/contracts';
import type { QuestionClassification } from '@study/contracts';

import { AgentRunner } from '../../core/ai/agent-runner.service.ts';
import { eventOf, StartsOn } from '../../core/outbox/outbox.decorators.ts';
import type { OutboxEventOf, OutboxInput } from '../../core/outbox/outbox.decorators.ts';
import { exhausted, outcome, settled } from '../../core/workflows/step-outcome.ts';
import { QuestionClassificationAgent } from '../agents/question-classification.agent.ts';
import { NoteQuestionsService } from '../note-questions.service.ts';
import { NotesService } from '../notes.service.ts';
import { unavailable } from './support/step-outcome.ts';

/**
 * Classifies a saved note version and publishes the result while that version is current. A
 * question is answered when the workspace answers questions automatically.
 */
@StartsOn('NoteQuestionRequested', {
  subscription: 'notes/question',
  emits: ['NoteGenerationRequested']
})
@Workflow('notes.question')
export class NoteQuestionWorkflow implements WorkflowRunner<OutboxInput, void> {
  constructor(
    private readonly questions: NoteQuestionsService,
    private readonly notes: NotesService,
    private readonly agents: AgentRunner
  ) {}

  async run(ctx: WorkflowContext, input: OutboxInput): Promise<void> {
    const event = eventOf(input) as OutboxEventOf<'NoteQuestionRequested'>;
    const version = { messageId: event.messageId, expectedActiveVersionId: event.versionId };
    const classified = await ctx
      .step('classify-question', ({ signal }) =>
        outcome(async (): Promise<QuestionClassification> => {
          const snapshot = this.questions.questionSnapshot(version);

          if (snapshot.manual) return { kind: snapshot.kind ?? 'undetermined' };

          const result = await this.agents.run(
            QuestionClassificationAgent,
            { text: snapshot.text },
            { maxRetries: 0, signal }
          );

          if (this.questions.questionSnapshot(version).manual)
            throw new StudyError('invalid_input', 'Question classification is manual');

          return result;
        })
      )
      .catch(exhausted);

    if (unavailable(classified)) return;

    const classification = settled<QuestionClassification>(classified);
    const published = await ctx
      .step('publish-question', () =>
        outcome(() => this.notes.publishQuestion({ ...version, ...classification }))
      )
      .catch(exhausted);

    if (!unavailable(published)) settled<void>(published);
  }
}
