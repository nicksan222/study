import type { Type } from '@nestjs/common';
import { Workflow } from '@nestjs/workflows';
import type { WorkflowContext, WorkflowRunner } from '@nestjs/workflows';
import type { RunSelectionContext } from '@study/contracts';

import { AgentRunner } from '../../../core/ai/agent-runner.service.ts';
import type { Agent } from '../../../core/ai/agent.base.ts';
import { eventOf, StartsOn } from '../../../core/outbox/outbox.decorators.ts';
import type { OutboxEventOf, OutboxInput } from '../../../core/outbox/outbox.decorators.ts';
import { exhausted, outcome, settled } from '../../../core/workflows/workflow-engine.module.ts';
import * as featureErrors from '../../errors.ts';
import {
  EnglishInstructionSuggestionAgent,
  EnglishTitleSuggestionAgent,
  ItalianInstructionSuggestionAgent,
  ItalianTitleSuggestionAgent
} from '../agents/transform-suggestion.agent.ts';
import { NoteContextService } from '../note-context.service.ts';

type SuggestionEvent = OutboxEventOf<'TransformSuggestionRequested'>;

type SuggestionAgent = Type<Agent<{ prompt: string }>>;

export const transformSuggestionSubscription = 'notes/transform-suggestion';

const writers: Record<
  SuggestionEvent['field'],
  Record<SuggestionEvent['language'], SuggestionAgent>
> = {
  title: { english: EnglishTitleSuggestionAgent, italian: ItalianTitleSuggestionAgent },
  instruction: {
    english: EnglishInstructionSuggestionAgent,
    italian: ItalianInstructionSuggestionAgent
  }
};

const fieldLimits: Record<SuggestionEvent['field'], number> = { title: 200, instruction: 1000 };

/** Bounds both evidence channels so notes cannot crowd out source passages. */
function suggestionPrompt(context: RunSelectionContext): string {
  return JSON.stringify({
    notes: context.includedNotes?.map(({ title }) => title?.slice(0, 200)),
    messages: context.messages
      .slice(-20)
      .map(({ role, text }) => ({ role, text: text.slice(0, 500) })),
    sources: context.inputs.slice(0, 20).map((target) => ({
      name: target.name.slice(0, 200),
      passages: target.excerpts.slice(0, 3).map(({ text }) => text.slice(0, 300))
    }))
  });
}

/** Suggests a Page title or instruction from a note's captured context; it publishes nothing. */
@StartsOn('TransformSuggestionRequested', { subscription: transformSuggestionSubscription })
@Workflow('notes.transform-suggestion')
export class TransformSuggestionWorkflow implements WorkflowRunner<OutboxInput, string> {
  constructor(
    private readonly context: NoteContextService,
    private readonly agents: AgentRunner
  ) {}

  async run(ctx: WorkflowContext, input: OutboxInput): Promise<string> {
    const event = eventOf(input) as SuggestionEvent;
    const generated = await ctx
      .step('generate-transform-suggestion', ({ signal }) =>
        outcome(async () => {
          const context = this.context.noteContext({ requestId: event.contextRequestId });

          if (!context.messages.length && !context.inputs.length)
            throw featureErrors.notEnough('No saved context for suggestion');

          const output = await this.agents.run(
            writers[event.field][event.language],
            { prompt: suggestionPrompt(context) },
            { maxRetries: 0, signal }
          );

          this.context.noteContext({ requestId: event.contextRequestId });
          const suggestion = output.trim();

          if (!suggestion || suggestion.length > fieldLimits[event.field])
            throw featureErrors.temporarilyUnavailable('Invalid transform suggestion');

          return suggestion;
        })
      )
      .catch(exhausted);

    return settled<string>(generated);
  }
}
