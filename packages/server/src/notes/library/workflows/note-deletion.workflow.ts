import { Workflow } from '@nestjs/workflows';
import type { WorkflowContext, WorkflowRunner } from '@nestjs/workflows';

import { eventOf, StartsOn } from '#core/outbox/outbox.decorators';
import type { OutboxEventOf, OutboxInput } from '#core/outbox/outbox.decorators';
import { WorkflowControlService } from '#core/workflows/workflow-control.service';

import { errorKindSchema, StudyError } from '../../../api/errors.ts';
import { NoteDeletionService } from '../note-deletion.service.ts';

/** Stops every run that carried the deleted note's content, then settles the deletion. */
@StartsOn('NoteDeletionRequested', { subscription: 'notes/deletion' })
@Workflow('notes.deletion')
export class NoteDeletionWorkflow implements WorkflowRunner<OutboxInput, void> {
  constructor(
    private readonly deletions: NoteDeletionService,
    private readonly control: WorkflowControlService
  ) {}

  async run(ctx: WorkflowContext, input: OutboxInput): Promise<void> {
    const { noteId, attempt } = eventOf(input) as OutboxEventOf<'NoteDeletionRequested'>;

    try {
      const executions = await ctx.step('retire', async () =>
        this.deletions.noteDeletionExecutions(noteId)
      );

      await ctx.step('terminate', async () => {
        await Promise.all(
          executions.map(async (id) => {
            await this.control.terminate(id, 'Note deleted');
            await this.control.result(id).catch(() => undefined);
          })
        );
      });
      await ctx.step('finish', async () => {
        await this.deletions.finishNoteDeletion({ noteId, attempt });
      });
    } catch (error) {
      const kind = error instanceof StudyError ? errorKindSchema.parse(error.kind) : 'internal';

      await ctx.step('fail', async () => {
        await this.deletions.failNoteDeletion({ noteId, attempt, errorKind: kind });
      });
    }
  }
}
