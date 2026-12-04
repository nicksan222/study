import { Workflow } from '@nestjs/workflows';
import type { WorkflowContext } from '@nestjs/workflows';

/** Recorded with the run, so it must be JSON: bigints and dates travel as strings. */
export interface ZzscratchThingInput {
  readonly id: string;
}

/**
 * Durable zzscratch-thing run. Each `ctx.step` result is journaled once; after a restart the
 * run resumes from its first unfinished step.
 */
@Workflow('zzscratch.zzscratch-thing')
export class ZzscratchThingWorkflow {
  async run(ctx: WorkflowContext, input: ZzscratchThingInput): Promise<string> {
    return ctx.step('zzscratch-thing', () => input.id);
  }
}
