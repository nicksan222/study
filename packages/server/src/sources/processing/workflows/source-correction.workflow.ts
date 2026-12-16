import { Workflow } from '@nestjs/workflows';
import type { WorkflowContext, WorkflowRunner } from '@nestjs/workflows';
import { sourceCorrectionWorkflow } from '@study/server/api';

import { eventOf, StartsOn } from '#core/outbox/outbox.decorators';
import type { OutboxEventOf, OutboxInput } from '#core/outbox/outbox.decorators';
import { exhausted, outcome } from '#core/workflows/workflow-engine.module';

import * as featureErrors from '../../errors.ts';
import { SourcesService } from '../../sources.service.ts';
import { correctBlockText } from '../../support/document.shared.ts';
import { SourcePublicationService } from '../source-publication.service.ts';

/** Applies one block correction to the current document and publishes it as a new snapshot. */
@StartsOn('SourceCorrectionRequested', {
  subscription: 'sources/correction',
  emits: ['SourceIndexed', 'SourceProcessingFailed']
})
@Workflow(sourceCorrectionWorkflow)
export class SourceCorrectionWorkflow implements WorkflowRunner<OutboxInput, string> {
  constructor(
    private readonly sources: SourcesService,
    private readonly publication: SourcePublicationService
  ) {}

  async run(ctx: WorkflowContext, input: OutboxInput): Promise<string> {
    const event = eventOf(input) as OutboxEventOf<'SourceCorrectionRequested'>;
    const corrected = await ctx
      .step('correct-source', () =>
        outcome(async () => {
          await this.publication.assertCurrent(event, String(event.documentId));
          const { document } = await this.sources.sourceDocument(event.sourceId);
          const block = document.blocks[event.ordinal];

          if (block?.text !== event.before)
            throw featureErrors.invalidInput('Source block is stale');

          return JSON.stringify({
            ...document,
            meta: {
              ...document.meta,
              corrected: true,
              omissions: [
                ...new Set([
                  ...document.meta.omissions,
                  'formatting' as const,
                  'structure' as const
                ])
              ]
            },
            blocks: document.blocks.map((item, ordinal) =>
              ordinal === event.ordinal ? correctBlockText(item, event.after) : item
            )
          });
        })
      )
      .catch(exhausted);

    return this.publication.settle(ctx, event, corrected);
  }
}
