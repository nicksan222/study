import { Workflow } from '@nestjs/workflows';
import type { WorkflowContext, WorkflowRunner } from '@nestjs/workflows';

import { eventOf, StartsOn } from '#core/outbox/outbox.decorators';
import type { OutboxEventOf, OutboxInput } from '#core/outbox/outbox.decorators';
import { WorkflowControlService } from '#core/workflows/workflow-control.service';

import { errorKindSchema, StudyError } from '../../api/errors.ts';
import { MaterialRetirementService } from '../material-retirement.service.ts';

/** Stops every run that carried the deleted material's content, then settles the deletion. */
@StartsOn('MaterialDeletionRequested', { subscription: 'materials/deletion' })
@Workflow('materials.deletion')
export class MaterialDeletionWorkflow implements WorkflowRunner<OutboxInput, void> {
  constructor(
    private readonly retirement: MaterialRetirementService,
    private readonly control: WorkflowControlService
  ) {}

  async run(ctx: WorkflowContext, input: OutboxInput): Promise<void> {
    const { materialId, attempt } = eventOf(input) as OutboxEventOf<'MaterialDeletionRequested'>;

    try {
      const executions = await ctx.step('retire', async () =>
        this.retirement.materialDeletionExecutions(materialId)
      );

      await ctx.step('terminate', async () => {
        await Promise.all(
          executions.map(async (id) => {
            await this.control.terminate(id, 'Material deleted');
            await this.control.result(id).catch(() => undefined);
          })
        );
      });
      await ctx.step('finish', async () => {
        await this.retirement.finishMaterialDeletion({ materialId, attempt });
      });
    } catch (error) {
      const kind = error instanceof StudyError ? errorKindSchema.parse(error.kind) : 'internal';

      await ctx.step('fail', async () => {
        await this.retirement.failMaterialDeletion({ materialId, attempt, errorKind: kind });
      });
    }
  }
}
