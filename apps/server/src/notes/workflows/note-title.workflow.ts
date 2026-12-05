import { Workflow } from '@nestjs/workflows';
import type { WorkflowContext, WorkflowRunner } from '@nestjs/workflows';
import { configurationWaitReasonSchema, StudyError } from '@study/contracts';
import type { TitleSnapshot } from '@study/contracts';

import { AgentRunner } from '../../core/ai/agent-runner.service.ts';
import { eventOf, StartsOn } from '../../core/outbox/outbox.decorators.ts';
import type { OutboxEventOf, OutboxInput } from '../../core/outbox/outbox.decorators.ts';
import { exhausted, outcome, settled } from '../../core/workflows/step-outcome.ts';
import { WorkflowConfigurationService } from '../../core/workflows/workflow-configuration.service.ts';
import { NoteTitleAgent } from '../agents/note-title.agent.ts';
import { generatedTitle, NoteTitlesService } from '../note-titles.service.ts';

type TitleEvent = OutboxEventOf<'NoteTitleRequested'>;

const snapshotJson = (value: unknown) =>
  JSON.stringify(value, (_key, item: unknown) =>
    typeof item === 'bigint' ? item.toString() : item
  );

function sameRequest(snapshot: TitleSnapshot, event: TitleEvent): boolean {
  return (
    snapshot.noteId === event.noteId &&
    snapshot.contextRevision === event.contextRevision &&
    snapshot.title === event.title &&
    snapshot.titleSource === event.titleSource &&
    snapshotJson(snapshot.messages) === snapshotJson(event.messages)
  );
}

/** Generates a note title from the captured history and publishes it while that history is current. */
@StartsOn('NoteTitleRequested', { subscription: 'notes/title' })
@Workflow('notes.title')
export class NoteTitleWorkflow implements WorkflowRunner<OutboxInput, string> {
  constructor(
    private readonly titles: NoteTitlesService,
    private readonly agents: AgentRunner,
    private readonly configuration: WorkflowConfigurationService
  ) {}

  async run(ctx: WorkflowContext, input: OutboxInput): Promise<string> {
    const event = eventOf(input) as TitleEvent;
    const title = await this.generateWhenConfigured(ctx, event);
    const published = await ctx
      .step('publish-title', () =>
        outcome(() => this.titles.publishTitle({ requestId: event.requestId, title }).requestId)
      )
      .catch(exhausted);

    return settled<string>(published);
  }

  private async generateWhenConfigured(ctx: WorkflowContext, event: TitleEvent): Promise<string> {
    for (let round = 1; ; round++) {
      const revision = await ctx.step(`configuration/${round}`, () =>
        this.configuration.revision()
      );
      const generated = await ctx
        .step(`generate-title/${round}`, ({ signal }) =>
          outcome(() => this.generate(event, signal))
        )
        .catch(exhausted);

      if (generated.ok) return generated.value;

      const reason = configurationWaitReasonSchema.safeParse(generated.kind);

      if (!reason.success) return settled(generated);

      await this.configuration.wait(ctx, `wait-for-configuration/${round}`, reason.data, revision);
    }
  }

  private async generate(event: TitleEvent, signal: AbortSignal): Promise<string> {
    const request = { requestId: event.requestId, eventId: event.eventId };
    const snapshot = this.titles.titleSnapshot(request);

    if (!sameRequest(snapshot, event))
      throw new StudyError('invalid_input', 'Title event identity mismatch');

    const output = await this.agents.run(
      NoteTitleAgent,
      {
        prompt: JSON.stringify({
          title: snapshot.title,
          messages: snapshot.messages.map(({ role, text }) => ({ role, text }))
        })
      },
      { maxRetries: 0, signal }
    );

    this.titles.titleSnapshot(request);

    return generatedTitle(output);
  }
}
