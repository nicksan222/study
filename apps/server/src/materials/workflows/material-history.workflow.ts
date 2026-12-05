import { Workflow } from '@nestjs/workflows';
import type { WorkflowContext, WorkflowRunner } from '@nestjs/workflows';
import { errorKindSchema, StudyError } from '@study/contracts';

import { eventOf, StartsOn } from '../../core/outbox/outbox.decorators.ts';
import type { OutboxEventOf, OutboxInput } from '../../core/outbox/outbox.decorators.ts';
import { WorkflowControlService } from '../../core/workflows/workflow-control.service.ts';
import { MaterialRetirementService } from '../material-retirement.service.ts';

/** Stops every run that carried pruned versions' content, then settles the prune. */
@StartsOn('MaterialHistoryPruneRequested', { subscription: 'materials/history' })
@Workflow('materials.history')
export class MaterialHistoryWorkflow implements WorkflowRunner<OutboxInput, void> {
  constructor(
    private readonly retirement: MaterialRetirementService,
    private readonly control: WorkflowControlService
  ) {}

  async run(ctx: WorkflowContext, input: OutboxInput): Promise<void> {
    const { operationId, attempt } = eventOf(
      input
    ) as OutboxEventOf<'MaterialHistoryPruneRequested'>;

    try {
      const executions = await ctx.step('retire', () =>
        this.retirement.materialHistoryExecutions(operationId)
      );

      await ctx.step('terminate', async () => {
        await Promise.all(
          executions.map(async (id) => {
            await this.control.terminate(id, 'Material history pruned');
            await this.control.result(id).catch(() => undefined);
          })
        );
      });
      await ctx.step('finish', () => {
        this.retirement.finishMaterialHistory({ operationId, attempt });
      });
    } catch (error) {
      const kind = error instanceof StudyError ? errorKindSchema.parse(error.kind) : 'internal';

      await ctx.step('fail', () => {
        this.retirement.failMaterialHistory({ operationId, attempt, errorKind: kind });
      });
    }
  }
}
