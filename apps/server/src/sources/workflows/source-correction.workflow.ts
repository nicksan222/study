import { Workflow } from '@nestjs/workflows';
import type { WorkflowContext, WorkflowRunner } from '@nestjs/workflows';
import { correctBlockText, sourceCorrectionWorkflow } from '@study/contracts';

import { eventOf, StartsOn } from '../../core/outbox/outbox.decorators.ts';
import type { OutboxEventOf, OutboxInput } from '../../core/outbox/outbox.decorators.ts';
import { exhausted, outcome } from '../../core/workflows/workflow-engine.module.ts';
import * as featureErrors from '../errors.ts';
import { SourcesService } from '../sources.service.ts';
import { assertCurrent, encodeDocument, settle } from './source-ingestion.workflow.ts';

/** Applies one block correction to the current document and publishes it as a new snapshot. */
@StartsOn('SourceCorrectionRequested', {
  subscription: 'sources/correction',
  emits: ['SourceIndexed', 'SourceProcessingFailed']
})
@Workflow(sourceCorrectionWorkflow)
export class SourceCorrectionWorkflow implements WorkflowRunner<OutboxInput, string> {
  constructor(private readonly sources: SourcesService) {}

  async run(ctx: WorkflowContext, input: OutboxInput): Promise<string> {
    const event = eventOf(input) as OutboxEventOf<'SourceCorrectionRequested'>;
    const corrected = await ctx
      .step('correct-source', () =>
        outcome(() => {
          assertCurrent(this.sources, event, String(event.documentId));
          const { document } = this.sources.sourceDocument(event.sourceId);
          const block = document.blocks[event.ordinal];

          if (block?.text !== event.before)
            throw featureErrors.invalidInput('Source block is stale');

          return encodeDocument({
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

    return settle(ctx, this.sources, event, corrected);
  }
}
