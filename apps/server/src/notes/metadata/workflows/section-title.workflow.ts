import { Workflow } from '@nestjs/workflows';
import type { WorkflowContext, WorkflowRunner } from '@nestjs/workflows';

import { AgentRunner } from '../../../core/ai/agent-runner.service.ts';
import { eventOf, StartsOn } from '../../../core/outbox/outbox.decorators.ts';
import type { OutboxEventOf, OutboxInput } from '../../../core/outbox/outbox.decorators.ts';
import {
  exhausted,
  outcome,
  settled,
  unavailable
} from '../../../core/workflows/workflow-engine.module.ts';
import * as featureErrors from '../../errors.ts';
import { SectionTitleAgent } from '../agents/section-title.agent.ts';
import { SectionTitlesService } from '../section-titles.service.ts';

/** Names a notebook section and records the name against the exact version it describes. */
@StartsOn('NoteSectionTitleRequested', { subscription: 'notes/section-title' })
@Workflow('notes.section-title')
export class SectionTitleWorkflow implements WorkflowRunner<OutboxInput, void> {
  constructor(
    private readonly sections: SectionTitlesService,
    private readonly agents: AgentRunner
  ) {}

  async run(ctx: WorkflowContext, input: OutboxInput): Promise<void> {
    const event = eventOf(input) as OutboxEventOf<'NoteSectionTitleRequested'>;
    const version = { messageId: event.messageId, expectedActiveVersionId: event.versionId };
    const generated = await ctx
      .step('generate-section-title', ({ signal }) =>
        outcome(async () => {
          const snapshot = this.sections.sectionTitleSnapshot(version);

          if (snapshot.noteId !== event.noteId)
            throw featureErrors.invalidInput('Section title event identity mismatch');

          if (snapshot.title) return snapshot.title;

          const output = await this.agents.run(
            SectionTitleAgent,
            { prompt: JSON.stringify({ text: snapshot.text }) },
            { maxRetries: 0, signal }
          );

          this.sections.sectionTitleSnapshot(version);

          const title = output.trim();

          if (!title)
            throw featureErrors.temporarilyUnavailable('Generated section title is empty');

          return title;
        })
      )
      .catch(exhausted);

    if (unavailable(generated)) return;

    const title = settled<string>(generated);
    const published = await ctx
      .step('publish-section-title', () =>
        outcome(() => this.sections.publishSectionTitle({ ...version, title }))
      )
      .catch(exhausted);

    if (!unavailable(published)) settled<void>(published);
  }
}
