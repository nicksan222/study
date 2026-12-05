import { Workflow } from '@nestjs/workflows';
import type { WorkflowContext, WorkflowRunner } from '@nestjs/workflows';
import type { TitleSnapshot } from '@study/contracts';

import { AgentRunner } from '../../../core/ai/agent-runner.service.ts';
import { eventOf, StartsOn } from '../../../core/outbox/outbox.decorators.ts';
import type { OutboxEventOf, OutboxInput } from '../../../core/outbox/outbox.decorators.ts';
import { WorkflowConfigurationService } from '../../../core/workflows/workflow-configuration.service.ts';
import { exhausted, outcome, settled } from '../../../core/workflows/workflow-engine.module.ts';
import * as featureErrors from '../../errors.ts';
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
    const generated = await this.configuration.runWhenConfigured<string>(ctx, (round) => {
      const step = round === 1 ? 'generate-title' : `generate-title/${round}`;

      return ctx
        .step(step, ({ signal }) => outcome(() => this.generate(event, signal), signal))
        .catch(exhausted);
    });
    const title = settled<string>(generated);
    const published = await ctx
      .step('publish-title', () =>
        outcome(() => this.titles.publishTitle({ requestId: event.requestId, title }).requestId)
      )
      .catch(exhausted);

    return settled<string>(published);
  }

  private async generate(event: TitleEvent, signal: AbortSignal): Promise<string> {
    const request = { requestId: event.requestId, eventId: event.eventId };
    const snapshot = this.titles.titleSnapshot(request);

    if (!sameRequest(snapshot, event))
      throw featureErrors.invalidInput('Title event identity mismatch');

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
