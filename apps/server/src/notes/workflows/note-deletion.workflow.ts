import { Workflow } from '@nestjs/workflows';
import type { WorkflowContext, WorkflowRunner } from '@nestjs/workflows';
import { errorKindSchema, StudyError } from '@study/contracts';

import { eventOf, StartsOn } from '../../core/outbox/outbox.decorators.ts';
import type { OutboxEventOf, OutboxInput } from '../../core/outbox/outbox.decorators.ts';
import { WorkflowControlService } from '../../core/workflows/workflow-control.service.ts';
import { NotesService } from '../notes.service.ts';

/** Stops every run that carried the deleted note's content, then settles the deletion. */
@StartsOn('NoteDeletionRequested', { subscription: 'notes/deletion' })
@Workflow('notes.deletion')
export class NoteDeletionWorkflow implements WorkflowRunner<OutboxInput, void> {
  constructor(
    private readonly notes: NotesService,
    private readonly control: WorkflowControlService
  ) {}

  async run(ctx: WorkflowContext, input: OutboxInput): Promise<void> {
    const { noteId, attempt } = eventOf(input) as OutboxEventOf<'NoteDeletionRequested'>;

    try {
      const executions = await ctx.step('retire', () => this.notes.noteDeletionExecutions(noteId));

      await ctx.step('terminate', async () => {
        await Promise.all(
          executions.map(async (id) => {
            await this.control.terminate(id, 'Note deleted');
            await this.control.result(id).catch(() => undefined);
          })
        );
      });
      await ctx.step('finish', () => {
        this.notes.finishNoteDeletion({ noteId, attempt });
      });
    } catch (error) {
      const kind = error instanceof StudyError ? errorKindSchema.parse(error.kind) : 'internal';

      await ctx.step('fail', () => {
        this.notes.failNoteDeletion({ noteId, attempt, errorKind: kind });
      });
    }
  }
}
