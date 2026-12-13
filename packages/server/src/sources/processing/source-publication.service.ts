import { Injectable } from '@nestjs/common';
import type { WorkflowContext } from '@nestjs/workflows';

import { exhausted, outcome } from '#core/workflows/workflow-engine.module';
import type { StepOutcome } from '#core/workflows/workflow-engine.module';

import { StudyError } from '../../api/errors.ts';
import type { ErrorKind } from '../../api/errors.ts';
import type { SourcePublicationRequested } from '../../api/events.ts';
import { documentSchema } from '../entities/document.entity.ts';
import * as featureErrors from '../errors.ts';
import { SourcesService } from '../sources.service.ts';

/** Failures requiring account or model configuration, or cancellation. */
const silentFailures: readonly ErrorKind[] = ['auth', 'config', 'model_unavailable', 'cancelled'];

@Injectable()
export class SourcePublicationService {
  constructor(private readonly sources: SourcesService) {}

  /**
   * Publishes the decoded document for the event's request, or records the failure once and fails
   * the run with it.
   */
  async settle(
    ctx: WorkflowContext,
    event: SourcePublicationRequested,
    decoded: StepOutcome<string>
  ): Promise<string> {
    const published = decoded.ok
      ? await ctx
          .step('publish-source', ({ attempt }) =>
            outcome(async () =>
              String(
                await this.sources.publishSourceDocument({
                  event,
                  document: documentSchema.parse(JSON.parse(decoded.value)),
                  owner: { instanceId: ctx.workflowId, step: 'publish-source', attempt }
                })
              )
            )
          )
          .catch(exhausted)
      : decoded;

    if (published.ok) return published.value;

    if (!silentFailures.includes(published.kind))
      await ctx.step('notice-source-failure', async ({ attempt }) => {
        try {
          await this.sources.noticeSourceProcessingFailure(event, {
            instanceId: ctx.workflowId,
            step: 'notice-source-failure',
            attempt
          });
        } catch (error) {
          if (!(error instanceof StudyError) || !['not_found', 'cancelled'].includes(error.kind))
            throw error;
        }
      });

    throw featureErrors.fromFailure(published.kind, published.message);
  }

  /** Fails with `invalid_input` unless the event still names the source's current request. */
  async assertCurrent(event: SourcePublicationRequested, documentId?: string): Promise<void> {
    const state = await this.sources.processingState(event.sourceId);

    if (
      state.revision !== event.inputVersion ||
      state.requestId !== event.requestId ||
      (documentId !== undefined && String(state.documentId) !== documentId)
    )
      throw featureErrors.invalidInput('Source processing is stale');
  }
}
