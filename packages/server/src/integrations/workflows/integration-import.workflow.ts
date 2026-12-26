import { StepFailedError, Workflow } from '@nestjs/workflows';
import type { WorkflowContext, WorkflowRunner, WorkflowStepContext } from '@nestjs/workflows';

import { errorKindSchema, isRetryable, StudyError } from '#api/errors';
import type { ErrorKind } from '#api/errors';
import { eventOf, StartsOn } from '#core/outbox';
import type { OutboxEventOf, OutboxInput } from '#core/outbox';
import type { AgentRunOwner } from '#core/workflows';

import type { IntegrationImport } from '../entities/integration-import.entity.ts';
import * as featureErrors from '../errors.ts';
import { IntegrationsService } from '../integrations.service.ts';

/**
 * A journaled step result: the keys the step leaves to publish (`null` once the import stopped),
 * or the domain failure it hit.
 */
type StepOutcome =
  | { readonly ok: true; readonly pending: readonly string[] | null }
  | { readonly ok: false; readonly kind: ErrorKind; readonly message: string };

const pendingKeys = (state: IntegrationImport) =>
  state.items.filter((item) => item.status === 'pending').map((item) => item.key);

/** Runs `work`, recording a non-retryable `StudyError` once; anything else retries the step. */
async function outcome(
  work: () => Promise<IntegrationImport>,
  remaining: (state: IntegrationImport) => readonly string[]
): Promise<StepOutcome> {
  // Notes publish without waiting on anything, so each step lets waiting requests go first.
  await new Promise((resolve) => setTimeout(resolve, 0));

  try {
    const state = await work();

    return { ok: true, pending: state.status === 'running' ? remaining(state) : null };
  } catch (error) {
    if (!(error instanceof StudyError) || isRetryable(error.kind)) throw error;

    return { ok: false, kind: errorKindSchema.parse(error.kind), message: error.message };
  }
}

function failureKind(error: unknown): ErrorKind {
  if (error instanceof StudyError) return errorKindSchema.parse(error.kind);

  return error instanceof StepFailedError ? 'transient' : 'internal';
}

/**
 * Publishes a confirmed integration import: reserves a destination note per item, publishes each
 * pending item, then completes the attempt. A failure settles the attempt as failed with the item
 * it stopped on, so a retry resumes from the items still pending.
 */
@StartsOn('IntegrationImportRequested', {
  subscription: 'integrations/import',
  emits: ['SourceProcessingRequested', 'PagePublished']
})
@Workflow('integrations.import')
export class IntegrationImportWorkflow implements WorkflowRunner<OutboxInput, void> {
  constructor(private readonly integrations: IntegrationsService) {}

  async run(ctx: WorkflowContext, input: OutboxInput): Promise<void> {
    const event = eventOf(input) as OutboxEventOf<'IntegrationImportRequested'>;
    const attempt = { id: event.importId, attempt: event.attempt };
    let key: string | undefined;
    const fenced = async (
      name: string,
      work: (owner: AgentRunOwner) => Promise<IntegrationImport>,
      remaining: (state: IntegrationImport) => readonly string[] = () => []
    ) => {
      const result = await ctx.step(name, (step: WorkflowStepContext) =>
        outcome(
          () => work({ instanceId: ctx.workflowId, step: name, attempt: step.attempt }),
          remaining
        )
      );

      if (!result.ok) throw featureErrors.fromFailure(result.kind, result.message);

      return result.pending;
    };

    try {
      // Only this step journals the keys. A list per published note would outgrow the journal.
      const pending = await fenced(
        'reserve-destinations',
        async (owner) => this.integrations.reserveImport({ ...attempt, owner }),
        pendingKeys
      );

      if (!pending) return;

      for (const item of pending) {
        key = item;
        const publication = { ...attempt, key: item };
        const published = await fenced(`publish/${item}`, async (owner) =>
          this.integrations.publishImportItem({ ...publication, owner })
        );

        if (!published) return;

        key = undefined;
      }

      await fenced('finish-import', async (owner) =>
        this.integrations.settleImport({ ...attempt, errorKind: null, owner })
      );
    } catch (error) {
      const errorKind = failureKind(error);
      const failedKey = key;

      await ctx.step('settle-failure', async () => {
        await this.integrations.settleImport({
          ...attempt,
          errorKind,
          ...(failedKey === undefined ? {} : { key: failedKey })
        });

        return true;
      });

      throw featureErrors.fromFailure(errorKind, 'Integration import failed', { cause: error });
    }
  }
}
